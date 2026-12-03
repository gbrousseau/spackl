import React, { useState, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, TextInput, ScrollView, Pressable, Platform, Image, Alert, ActivityIndicator, Modal } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Calendar from 'expo-calendar/legacy';
import { addDays } from 'date-fns';
import { Users, Save, Trash2, Search, X, UserPlus, User } from 'lucide-react-native';
import { useTheme } from '@/context/ThemeContext';
import { useCalendar } from '@/context/CalendarContext';
import { LocationAutocomplete } from '@/components/LocationAutocomplete';
import { DateTimePicker } from '@/components/DateTimePicker';
import { useEventSync } from '@/hooks/useEventSync';
import { EventService, ValidationError } from '@/services/EventService';
import { InvitationService } from '@/services/InvitationService';
import { EventAttendee, EventDetails, EventInvitation } from '@/types/calendar';
import { FIREBASE_AUTH } from '@/firebaseConfig';
import { useContacts } from '@/context/ContactsContext';
import { useGroups } from '@/context/GroupContext';
import { Group } from '@/services/GroupService';
import { deduplicateInvitees, invitationRecipient } from '@/lib/invitationRecipients';

type Participant = {
  id: string;
  userId?: string;
  name: string;
  email?: string;
  phoneNumber?: string;
  imageAvailable?: boolean;
  image?: { uri: string };
};

type ParticipantSelection = {
  participants: Participant[];
  message: string | null;
  error: string | null;
};

function preferredPhoneNumber(phones?: { number: string }[]) {
  return phones?.find((phone) => /^\+[1-9]\d{6,14}$/.test(phone.number.replace(/[\s().-]/g, '')))?.number
    ?? phones?.[0]?.number;
}

function initialEvent(selectedDateParam: string | null) {
  const now = new Date();
  const startDate = selectedDateParam ? new Date(selectedDateParam) : now;
  if (selectedDateParam) {
    startDate.setHours(now.getHours(), now.getMinutes(), 0, 0);
  }
  const endDate = new Date(startDate);
  endDate.setHours(endDate.getHours() + 1);
  return { title: '', startDate, endDate, location: '', notes: '' };
}

export default function EventScreen() {
  const router = useRouter();
  const { isDark } = useTheme();
  const { refreshEvents } = useCalendar();
  const { contacts: deviceContacts, getContact, loading: contactsLoading, error: contactsError, refreshContacts } = useContacts();
  const { groups, loading: groupsLoading, error: groupsError } = useGroups();
  const params = useLocalSearchParams();
  const id = typeof params.id === 'string' && params.id ? params.id : null;
  const calendarId = typeof params.calendarId === 'string' && params.calendarId ? params.calendarId : null;
  const selectedDateParam = typeof params.selectedDate === 'string' && params.selectedDate ? params.selectedDate : null;
  const { saveEvent, updateEvent, loading: isSaving, deleteEvent } = useEventSync();
  const [event, setEvent] = useState(() => initialEvent(selectedDateParam));
  const [selection, setSelection] = useState<ParticipantSelection>({
    participants: [], message: null, error: null,
  });
  const { participants, message: selectionMessage, error: selectionError } = selection;
  const [originalInvitees, setOriginalInvitees] = useState<EventAttendee[]>([]);
  const [organizer, setOrganizer] = useState<EventInvitation['organizer'] | null>(null);
  const [showContactPicker, setShowContactPicker] = useState(false);
  const [pickerMode, setPickerMode] = useState<'contacts' | 'groups'>('contacts');
  const [review, setReview] = useState<{ details: EventDetails; removed: EventAttendee[] } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const saving = useRef(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadedEventId, setLoadedEventId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canSave = !isSaving && !submitting && !loading && (!id || loadedEventId === id);
  const contacts: Participant[] = deviceContacts.map((contact) => ({
    id: contact.id, name: contact.name, userId: contact.userId, email: contact.email,
    phoneNumber: preferredPhoneNumber(contact.phoneNumbers),
    imageAvailable: contact.imageAvailable, image: contact.image,
  }));

  const loadEvent = useCallback(async (isActive: () => boolean) => {
    setLoading(true);
    setLoadedEventId(null);
    setSelection({ participants: [], message: null, error: null });
    setOriginalInvitees([]);
    setReview(null);
    setShowContactPicker(false);
    setOrganizer(null);
    setSearchQuery('');
    setError(null);
    if (!id) {
      setEvent(initialEvent(selectedDateParam));
      setLoading(false);
      return;
    }

    if (!calendarId) {
      setError('Calendar ID is missing. Reopen this event from the calendar.');
      setLoading(false);
      return;
    }

    if (Platform.OS === 'web') {
      setEvent({
        title: 'Sample Event',
        startDate: new Date(),
        endDate: addDays(new Date(), 1),
        location: 'Sample Location',
        notes: 'Sample Notes',
      });
      setSelection({ participants: [
        {
          id: '1',
          name: 'Alice Johnson',
          email: 'alice@example.com',
        },
      ], message: null, error: null });
      setLoadedEventId(id);
      setLoading(false);
      return;
    }

    try {
      const { status } = await Calendar.requestCalendarPermissionsAsync();
      if (!isActive()) return;
      if (status !== 'granted') {
        setError('Calendar permission was denied');
        return;
      }

      const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
      if (!isActive()) return;
      const calendar = calendars.find(cal => cal.id === calendarId);
      
      if (!calendar) {
        setError('Calendar not found');
        setLoading(false);
        return;
      }

      try {
        // Get event from local calendar
        const eventDetails = await Calendar.getEventAsync(id);
        if (!isActive()) return;
        
        if (!eventDetails) {
          setError('Event not found');
          return;
        }

        // Set basic event details from local calendar
        setEvent({
          title: eventDetails.title,
          startDate: new Date(eventDetails.startDate),
          endDate: new Date(eventDetails.endDate),
          location: eventDetails.location || '',
          notes: eventDetails.notes || '',
        });
        if (eventDetails.organizerEmail) {
          setOrganizer({ name: eventDetails.organizerEmail, email: eventDetails.organizerEmail });
        }

        // Try to get attendees from local calendar first
        if ('attendees' in eventDetails) {
          setSelection({ participants: (eventDetails.attendees as Array<{email?: string, name?: string, phoneNumber?: string, userId?: string}>).map(attendee => ({
            id: attendee.email || attendee.name || '',
            userId: attendee.userId,
            name: attendee.name || attendee.email || '',
            email: attendee.email || '',
            phoneNumber: attendee.phoneNumber || '',
          })), message: null, error: null });
        }

        // Also fetch event details from Firestore to get the complete attendee list
        try {
          const currentUser = FIREBASE_AUTH.currentUser;
          if (!currentUser) {
            setError('Sign in before editing this event.');
            return;
          }
          
          const eventService = new EventService(currentUser.uid);
          const firestoreEvent = await eventService.getEventByLocalId(id);
          if (!isActive() || FIREBASE_AUTH.currentUser?.uid !== currentUser.uid) return;
          if (firestoreEvent) {
            setOrganizer(firestoreEvent.organizer);
          } else {
            const invitation = await new InvitationService(currentUser).getByLocalEventId(id);
            if (!isActive() || FIREBASE_AUTH.currentUser?.uid !== currentUser.uid) return;
            if (invitation) setOrganizer(invitation.organizer);
          }
          
          if (firestoreEvent) {
            const savedInvitees = deduplicateInvitees(firestoreEvent.attendees ?? []);
            setOriginalInvitees(savedInvitees);
            // Update participants with Firestore data
            setSelection({ participants: savedInvitees.map((attendee) => ({
              id: invitationRecipient(attendee).key,
              userId: attendee.userId,
              name: attendee.name || attendee.email || '',
              email: attendee.email || '',
              phoneNumber: attendee.phoneNumber || '',
            })), message: null, error: null });
          }
          setLoadedEventId(id);
        } catch (firestoreErr) {
          if (!isActive()) return;
          console.error('Error fetching event from Firestore:', firestoreErr);
          setError('Failed to load invitation details. Reopen this event before saving.');
        }
      } catch (eventErr) {
        if (!isActive()) return;
        console.error('Error loading event:', eventErr);
        setError('Event not found');
      }
    } catch (err) {
      if (!isActive()) return;
      setError('Failed to load event details');
      console.error('Error loading event:', err);
    } finally {
      if (isActive()) setLoading(false);
    }
  }, [id, calendarId, selectedDateParam]);

  useFocusEffect(useCallback(() => {
    let active = true;
    void loadEvent(() => active);
    return () => { active = false; };
  }, [loadEvent]));

  const handleDeleteEvent = async () => {
    if (!id || !calendarId) {
      setError('Invalid event or calendar ID');
      return;
    }

    if (Platform.OS === 'web') {
      console.log('Deleting events not supported on web');
      router.back();
      return;
    }

    try {
      const { status } = await Calendar.requestCalendarPermissionsAsync();
      if (status !== 'granted') {
        setError('Calendar permission was denied');
        return;
      }

      Alert.alert(
        'Delete Event',
        'Are you sure you want to delete this event?',
        [
          {
            text: 'Cancel',
            style: 'cancel'
          },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              try {
                // Use EventService to delete the event (this will also remove invitations)
                await deleteEvent(id);
                
                // Refresh the calendar view
                await refreshEvents(new Date());
                router.back();
              } catch (err) {
                console.error('Error deleting event:', err);
                setError(err instanceof Error ? err.message : 'Failed to delete event');
              }
            }
          }
        ]
      );
    } catch (err) {
      console.error('Error accessing calendar:', err);
      setError('Failed to access calendar');
    }
  };

  const handleSaveEvent = async (eventDetails: EventDetails) => {
    if (!canSave || saving.current) return;
    saving.current = true;
    setSubmitting(true);
    setError(null);
    try {
      if (Platform.OS !== 'web') {
        const { status } = await Calendar.requestCalendarPermissionsAsync();
        if (status !== 'granted') {
          setError('Calendar permission was denied');
          return;
        }
      }

      if (!id) {
        const savedEvent = await saveEvent(eventDetails);
        if (!savedEvent) {
          throw new Error('Failed to save event');
        }
      } else {
        const updatedEvent = await updateEvent(id, eventDetails);
        if (!updatedEvent) {
          throw new Error('Failed to update event');
        }
      }

      await refreshEvents(new Date());
      
      setReview(null);
      router.back();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save event';
      setError(message);
      if (err instanceof ValidationError) {
        Alert.alert('Check event details', message);
      } else {
        console.error('Error saving event:', err);
      }
    } finally {
      saving.current = false;
      setSubmitting(false);
    }
  };

  const prepareSave = () => {
    if (!canSave) return;
    try {
      const attendees = deduplicateInvitees(participants).map(
        ({ userId, name, email, phoneNumber }) => ({
          ...(userId ? { userId } : {}),
          name,
          ...(email ? { email } : {}),
          ...(phoneNumber ? { phoneNumber } : {}),
        }),
      );
      const details: EventDetails = { ...event, title: event.title || 'New Event', attendees };
      const keys = new Set(attendees.map((attendee) => invitationRecipient(attendee).key));
      const removed = originalInvitees.filter((attendee) => !keys.has(invitationRecipient(attendee).key));
      setError(null);
      if (attendees.length || removed.length) setReview({ details, removed });
      else void handleSaveEvent(details);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to review invitations.');
    }
  };

  const addParticipants = (added: Participant[], source: string) => {
    setSelection((previous) => {
      try {
        if (!added.length) throw new Error('This group has no members. Add contacts to the group first.');
        const next = deduplicateInvitees([...previous.participants, ...added]);
        return {
          participants: next,
          error: null,
          message: `${next.length - previous.participants.length} new recipients added from ${source}. ${next.length} total; duplicate delivery identities are included only once.`,
        };
      } catch (err) {
        return {
          ...previous,
          message: null,
          error: `${source}: ${err instanceof Error ? err.message : 'Unable to add recipients.'} No recipients were added.`,
        };
      }
    });
  };

  const addGroup = (group: Group) => {
    const members = group.members.map((member): Participant => {
      const matched = getContact(member.id);
      // Native contact IDs are installation-local; require the saved email too.
      const sameEmail = member.email && matched?.email?.trim().toLowerCase() === member.email.trim().toLowerCase();
      return {
        id: `group:${group.id}:${member.id}`,
        name: member.name,
        email: member.email,
        userId: sameEmail ? matched?.userId : undefined,
        phoneNumber: preferredPhoneNumber(member.phoneNumbers),
      };
    });
    addParticipants(members, group.name);
  };

  const addParticipant = (contact: Participant) => {
    addParticipants([contact], contact.name);
    setSearchQuery('');
  };

  const removeParticipant = (participantId: string) => {
    setSelection((previous) => ({
      participants: previous.participants.filter((participant) => participant.id !== participantId),
      message: null,
      error: null,
    }));
  };

  const filteredContacts = contacts.filter(contact => {
    if (participants.some(p => p.id === contact.id)) {
      return false;
    }
    
    if (!searchQuery.trim()) return true;
    
    const searchTerms = searchQuery.toLowerCase().trim().split(' ');
    const searchString = `${contact.name} ${contact.email || ''}`.toLowerCase();
    return searchTerms.every(term => searchString.includes(term));
  });
  const filteredGroups = groups.filter((group) => group.name.toLowerCase().includes(searchQuery.trim().toLowerCase()));

  if (loading) {
    return (
      <View style={[styles.centerContainer, isDark && styles.containerDark]}>
        <Text style={[styles.loadingText, isDark && styles.textLight]}>Loading event details...</Text>
      </View>
    );
  }

  return (
    <ScrollView style={[styles.container, isDark && styles.containerDark]}>
      <View style={styles.form}>
        {error && (
          <View accessible accessibilityRole="alert" style={styles.errorContainer}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        <View style={styles.inputGroup}>
          <Text style={[styles.label, isDark && styles.textLight]}>Event Title</Text>
          <TextInput
            style={[styles.input, isDark && styles.inputDark, isDark && styles.textLight]}
            value={event.title}
            onChangeText={(text) => setEvent({ ...event, title: text })}
            placeholder="Enter event title"
            placeholderTextColor={isDark ? '#94a3b8' : '#64748b'}
          />
        </View>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, isDark && styles.textLight]}>Start</Text>
          <View style={[styles.dateTimeContainer, isDark && styles.dateTimeContainerDark]}>
            <DateTimePicker
              value={event.startDate}
              onChange={(date) => {
                setEvent(prev => ({
                  ...prev,
                  startDate: date,
                  endDate: date > prev.endDate ? date : prev.endDate,
                }));
              }}
              mode="date"
              isDark={isDark}
            />
          </View>
          <View style={[styles.timeContainer, isDark && styles.timeContainerDark]}>
            <DateTimePicker
              value={event.startDate}
              onChange={(date) => {
                setEvent(prev => ({
                  ...prev,
                  startDate: date,
                  endDate: date > prev.endDate ? date : prev.endDate,
                }));
              }}
              mode="time"
              isDark={isDark}
            />
          </View>
        </View>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, isDark && styles.textLight]}>End</Text>
          <View style={[styles.dateTimeContainer, isDark && styles.dateTimeContainerDark]}>
            <DateTimePicker
              value={event.endDate}
              onChange={(date) => {
                setEvent(prev => ({
                  ...prev,
                  endDate: date,
                  startDate: date < prev.startDate ? date : prev.startDate,
                }));
              }}
              mode="date"
              isDark={isDark}
            />
          </View>
          <View style={[styles.timeContainer, isDark && styles.timeContainerDark]}>
            <DateTimePicker
              value={event.endDate}
              onChange={(date) => {
                setEvent(prev => ({
                  ...prev,
                  endDate: date,
                  startDate: date < prev.startDate ? date : prev.startDate,
                }));
              }}
              mode="time"
              isDark={isDark}
            />
          </View>
        </View>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, isDark && styles.textLight]}>Location</Text>
          <LocationAutocomplete
            value={event.location}
            onLocationSelect={(location) => setEvent({ ...event, location })}
            isDark={isDark}
          />
        </View>

        <View style={styles.inputGroup}>
          <View style={styles.labelRow}>
            <Text style={[styles.label, isDark && styles.textLight]}>Participants ({participants.length} {participants.length === 1 ? 'invitee' : 'invitees'})</Text>
            <Pressable
              style={styles.addParticipantButton}
              onPress={() => {
                setShowContactPicker(true);
                setSearchQuery('');
              }}>
              <UserPlus size={20} color="#0891b2" />
              <Text style={styles.addParticipantText}>Add</Text>
            </Pressable>
          </View>
          <Text style={[styles.contactEmail, isDark && styles.textMuted]}>
            Add contacts or groups, then review before saving. Group membership is copied now; later group changes do not change this event.
          </Text>
          {selectionMessage && <Text accessibilityLiveRegion="polite" style={[styles.contactEmail, isDark && styles.textMuted]}>{selectionMessage}</Text>}
          {selectionError && <Text accessibilityRole="alert" style={styles.errorText}>{selectionError}</Text>}

          {organizer && (
            <View style={[styles.participantsList, isDark && styles.participantsListDark]}>
              <View style={[styles.participantItem, isDark && styles.participantItemDark]}>
                <View style={[styles.participantImagePlaceholder, isDark && styles.participantImagePlaceholderDark]}>
                  <User size={16} color={isDark ? '#94a3b8' : '#64748b'} />
                </View>
                <View style={styles.participantInfo}>
                  <Text style={[styles.participantName, isDark && styles.textLight]}>
                    {organizer.name || organizer.email}
                  </Text>
                  {organizer.email && organizer.email !== organizer.name && (
                    <Text style={[styles.participantEmail, isDark && styles.textMuted]}>{organizer.email}</Text>
                  )}
                  <Text style={[styles.participantEmail, isDark && styles.textMuted]}>Organizer</Text>
                </View>
              </View>
            </View>
          )}
          {participants.length > 0 ? (
            <View style={[styles.participantsList, isDark && styles.participantsListDark]}>
              {participants.map((participant) => (
                <View key={participant.id} style={[styles.participantItem, isDark && styles.participantItemDark]}>
                  {participant.imageAvailable && participant.image ? (
                    <Image
                      source={{ uri: participant.image.uri }}
                      style={styles.participantImage}
                    />
                  ) : (
                    <View style={[styles.participantImagePlaceholder, isDark && styles.participantImagePlaceholderDark]}>
                      <User size={16} color={isDark ? '#94a3b8' : '#64748b'} />
                    </View>
                  )}
                  <View style={styles.participantInfo}>
                    <Text style={[styles.participantName, isDark && styles.textLight]}>{participant.name}</Text>
                    {participant.email && (
                      <Text style={[styles.participantEmail, isDark && styles.textMuted]}>{participant.email}</Text>
                    )}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${participant.name}`}
                    style={styles.removeParticipantButton}
                    onPress={() => removeParticipant(participant.id)}>
                    <X size={16} color="#ef4444" />
                  </Pressable>
                </View>
              ))}
            </View>
          ) : !organizer ? (
            <View style={[styles.noParticipants, isDark && styles.noParticipantsDark]}>
              <Users size={24} color={isDark ? '#94a3b8' : '#64748b'} />
              <Text style={[styles.noParticipantsText, isDark && styles.textMuted]}>No participants added</Text>
            </View>
          ) : null}
        </View>

        {showContactPicker && (
          <View style={[styles.contactPicker, isDark && styles.contactPickerDark]}>
            <View style={styles.pickerTabs}>
              {(['contacts', 'groups'] as const).map((mode) => (
                <Pressable key={mode} accessibilityRole="button" accessibilityState={{ selected: pickerMode === mode }} onPress={() => setPickerMode(mode)}>
                  <Text style={[styles.addParticipantText, pickerMode === mode && styles.selectedTab]}>{mode === 'contacts' ? 'Contacts' : 'Groups'}</Text>
                </Pressable>
              ))}
              <Pressable accessibilityRole="button" accessibilityLabel="Close recipient picker" onPress={() => setShowContactPicker(false)}>
                <X size={20} color={isDark ? '#94a3b8' : '#64748b'} />
              </Pressable>
            </View>
            <View style={styles.searchContainer}>
              <Search size={20} color={isDark ? '#94a3b8' : '#64748b'} />
              <TextInput
                style={[styles.searchInput, isDark && styles.textLight]}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder={pickerMode === 'contacts' ? 'Search contacts...' : 'Search groups...'}
                placeholderTextColor={isDark ? '#94a3b8' : '#64748b'}
                autoFocus
              />
              {searchQuery.length > 0 && (
                <Pressable onPress={() => setSearchQuery('')}>
                  <X size={20} color={isDark ? '#94a3b8' : '#64748b'} />
                </Pressable>
              )}
            </View>

            <ScrollView 
              style={styles.contactsList}
              nestedScrollEnabled
              contentContainerStyle={styles.contactsListContent}
              showsVerticalScrollIndicator={true}
              bounces={true}>
              {pickerMode === 'groups' ? (
                groupsLoading ? <ActivityIndicator accessibilityLabel="Loading groups" /> :
                groupsError ? <Text accessibilityRole="alert" style={styles.errorText}>{groupsError}</Text> :
                filteredGroups.length ? filteredGroups.map((group) => (
                  <Pressable key={group.id} accessibilityRole="button" accessibilityLabel={`Add group ${group.name}`} style={[styles.contactItem, isDark && styles.contactItemDark]} onPress={() => addGroup(group)}>
                    <View style={styles.contactInfo}>
                      <Text style={[styles.contactName, isDark && styles.textLight]}>{group.name}</Text>
                      <Text style={[styles.contactEmail, isDark && styles.textMuted]}>{group.members.length} members - add current members</Text>
                    </View>
                    <UserPlus size={20} color="#0891b2" />
                  </Pressable>
                )) : <Text style={[styles.noContactsText, isDark && styles.textMuted]}>{groups.length ? 'No groups match your search.' : 'No groups yet. Create a contact group first.'}</Text>
              ) : contactsLoading ? <ActivityIndicator accessibilityLabel="Loading contacts" /> : contactsError ? (
                <View>
                  <Text accessibilityRole="alert" style={styles.errorText}>{contactsError}</Text>
                  <Pressable accessibilityRole="button" onPress={() => { void refreshContacts(); }}>
                    <Text style={styles.addParticipantText}>Retry Contacts</Text>
                  </Pressable>
                </View>
              ) : filteredContacts.length > 0 ? (
                filteredContacts.map((contact) => (
                  <Pressable
                    key={contact.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Add contact ${contact.name}`}
                    style={[styles.contactItem, isDark && styles.contactItemDark]}
                    onPress={() => addParticipant(contact)}>
                    {contact.imageAvailable && contact.image ? (
                      <Image
                        source={{ uri: contact.image.uri }}
                        style={styles.contactImage}
                      />
                    ) : (
                      <View style={[styles.contactImagePlaceholder, isDark && styles.contactImagePlaceholderDark]}>
                        <User size={20} color={isDark ? '#94a3b8' : '#64748b'} />
                      </View>
                    )}
                    <View style={styles.contactInfo}>
                      <Text style={[styles.contactName, isDark && styles.textLight]}>{contact.name}</Text>
                      {contact.email && (
                        <Text style={[styles.contactEmail, isDark && styles.textMuted]}>{contact.email}</Text>
                      )}
                    </View>
                  </Pressable>
                ))
              ) : (
                <View style={styles.noContactsMessage}>
                  <Text style={[styles.noContactsText, isDark && styles.textMuted]}>
                    {Platform.OS === 'web'
                      ? 'Device contacts are not available in a browser. Use the Android or iOS app.'
                      : searchQuery.trim()
                      ? 'No contacts found matching your search'
                      : 'No more contacts available to add'}
                  </Text>
                </View>
              )}
            </ScrollView>
          </View>
        )}

        <View style={styles.inputGroup}>
          <Text style={[styles.label, isDark && styles.textLight]}>Notes</Text>
          <TextInput
            style={[styles.input, styles.textArea, isDark && styles.inputDark, isDark && styles.textLight]}
            value={event.notes}
            onChangeText={(text) => setEvent({ ...event, notes: text })}
            placeholder="Add notes"
            placeholderTextColor={isDark ? '#94a3b8' : '#64748b'}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
          />
        </View>

        <View style={styles.buttonContainer}>
          {id && (
            <Pressable 
              style={[styles.deleteButton, isDark && styles.deleteButtonDark]} 
              onPress={handleDeleteEvent}>
              <Trash2 size={20} color="#ef4444" />
              <Text style={styles.deleteButtonText}>Delete Event</Text>
            </Pressable>
          )}

          <Pressable 
            style={[styles.saveButton, !canSave && styles.buttonDisabled]}
            accessibilityRole="button"
            onPress={prepareSave}
            disabled={!canSave}>
            <Save size={20} color="#ffffff" />
            <Text style={styles.saveButtonText}>
              {isSaving || submitting ? 'Saving...' : participants.length || originalInvitees.length ? 'Review Invitations' : id ? 'Save Changes' : 'Create Event'}
            </Text>
          </Pressable>
        </View>
        <Modal visible={!!review} transparent animationType="slide" onRequestClose={() => { if (!submitting && !isSaving) setReview(null); }}>
          <View style={styles.modalOverlay}>
            <View accessibilityViewIsModal style={[styles.reviewContent, isDark && styles.containerDark]}>
              <Text accessibilityRole="header" style={[styles.label, isDark && styles.textLight]}>Review Invitations</Text>
              <Text style={[styles.contactName, isDark && styles.textLight]}>{review?.details.title}</Text>
              <Text style={[styles.contactEmail, isDark && styles.textMuted]}>No invitations are sent until you confirm. Existing responses are preserved.</Text>
              {error && <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>}
              <ScrollView>
                <Text style={[styles.label, isDark && styles.textLight]}>{review?.details.attendees?.length ?? 0} {review?.details.attendees?.length === 1 ? 'recipient' : 'recipients'}</Text>
                {review?.details.attendees?.map((attendee) => {
                  const recipient = invitationRecipient(attendee);
                  return (
                    <View key={recipient.key} style={styles.contactItem}>
                      <View style={styles.contactInfo}>
                        <Text style={[styles.contactName, isDark && styles.textLight]}>{attendee.name || attendee.email || attendee.phoneNumber || 'Spackl contact'}</Text>
                        <Text style={[styles.contactEmail, isDark && styles.textMuted]}>
                          {recipient.recipientUid ? `Spackl account${attendee.email ? ` (${attendee.email})` : ''}` : recipient.recipientEmail || recipient.recipientPhone}
                        </Text>
                      </View>
                    </View>
                  );
                })}
                {!!review?.removed.length && (
                  <>
                    <Text style={styles.errorText}>{review.removed.length} {review.removed.length === 1 ? 'invitation' : 'invitations'} will be cancelled</Text>
                    {review.removed.map((attendee) => <Text key={invitationRecipient(attendee).key} style={[styles.contactEmail, isDark && styles.textMuted]}>{attendee.name || attendee.email || attendee.phoneNumber || 'Spackl contact'}</Text>)}
                  </>
                )}
              </ScrollView>
              <Pressable accessibilityRole="button" disabled={!canSave} style={[styles.reviewConfirm, !canSave && styles.buttonDisabled]} onPress={() => { if (review) void handleSaveEvent(review.details); }}>
                <Text style={styles.saveButtonText}>{submitting || isSaving ? 'Saving...' : 'Confirm & Save'}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={submitting || isSaving} onPress={() => setReview(null)}>
                <Text style={styles.addParticipantText}>Back to Editing</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pickerTabs: {
    flexDirection: 'row', justifyContent: 'space-between', padding: 12, gap: 16,
  },
  selectedTab: { textDecorationLine: 'underline' },
  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 24,
  },
  reviewContent: {
    backgroundColor: '#ffffff', borderRadius: 12, padding: 20, maxHeight: '90%', gap: 12,
  },
  reviewConfirm: {
    backgroundColor: '#0891b2', borderRadius: 12, padding: 16, alignItems: 'center',
  },
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  containerDark: {
    backgroundColor: '#0f172a',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
  },
  form: {
    padding: 24,
  },
  errorContainer: {
    backgroundColor: '#fee2e2',
    padding: 16,
    borderRadius: 12,
    marginBottom: 24,
    flexDirection: 'row',
    alignItems: 'center',
  },
  errorText: {
    fontFamily: 'Inter_500Medium',
    color: '#ef4444',
    fontSize: 14,
    flex: 1,
  },
  loadingText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 16,
    color: '#0f172a',
  },
  inputGroup: {
    marginBottom: 24,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  label: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
    color: '#64748b',
    marginBottom: 8,
  },
  input: {
    fontFamily: 'Inter_400Regular',
    flex: 1,
    fontSize: 16,
    color: '#0f172a',
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  inputDark: {
    backgroundColor: '#1e293b',
    borderColor: '#334155',
  },
  inputWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  textArea: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    height: 120,
    textAlignVertical: 'top',
  },
  row: {
    flexDirection: 'row',
    marginBottom: 24,
    gap: 16,
  },
  dateTimeContainer: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: {
          width: 0,
          height: 2,
        },
        shadowOpacity: 0.05,
        shadowRadius: 3.84,
      },
      android: {
        elevation: 2,
      },
      web: {
        boxShadow: '0px 2px 4px rgba(0, 0, 0, 0.05)',
      },
    }),
    marginBottom: 12,
  },
  dateTimeContainerDark: {
    backgroundColor: '#1e293b',
    borderColor: '#334155',
  },
  timeContainer: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: {
          width: 0,
          height: 2,
        },
        shadowOpacity: 0.05,
        shadowRadius: 3.84,
      },
      android: {
        elevation: 2,
      },
      web: {
        boxShadow: '0px 2px 4px rgba(0, 0, 0, 0.05)',
      },
    }),
  },
  timeContainerDark: {
    backgroundColor: '#1e293b',
    borderColor: '#334155',
  },
  addParticipantButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#e0f2fe',
  },
  addParticipantText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
    color: '#0891b2',
    marginLeft: 6,
  },
  participantsList: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 12,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: {
          width: 0,
          height: 2,
        },
        shadowOpacity: 0.05,
        shadowRadius: 3.84,
      },
      android: {
        elevation: 2,
      },
      web: {
        boxShadow: '0px 2px 4px rgba(0, 0, 0, 0.05)',
      },
    }),
  },
  participantsListDark: {
    backgroundColor: '#1e293b',
    borderColor: '#334155',
  },
  participantItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    marginBottom: 10,
  },
  participantItemDark: {
    backgroundColor: '#0f172a',
  },
  participantImage: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 12,
  },
  participantImagePlaceholder: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  participantImagePlaceholderDark: {
    backgroundColor: '#1e293b',
  },
  participantInfo: {
    flex: 1,
  },
  participantName: {
    fontFamily: 'Inter_500Medium',
    fontSize: 15,
    color: '#0f172a',
  },
  participantEmail: {
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    color: '#64748b',
    marginTop: 2,
  },
  removeParticipantButton: {
    padding: 6,
    backgroundColor: '#fee2e2',
    borderRadius: 8,
  },
  noParticipants: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 24,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.05,
    shadowRadius: 3.84,
    elevation: 2,
  },
  noParticipantsDark: {
    backgroundColor: '#1e293b',
    borderColor: '#334155',
  },
  noParticipantsText: {
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
    color: '#64748b',
    marginTop: 12,
  },
  contactPicker: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 24,
    maxHeight: 300,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.05,
    shadowRadius: 3.84,
    elevation: 2,
  },
  contactPickerDark: {
    backgroundColor: '#1e293b',
    borderColor: '#334155',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  searchInput: {
    flex: 1,
    fontFamily: 'Inter_400Regular',
    fontSize: 16,
    color: '#0f172a',
    marginLeft: 12,
    marginRight: 12,
  },
  contactsList: {
    maxHeight: 300,
  },
  contactsListContent: {
    padding: 12,
    overflow: 'scroll',
  },
  contactItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    marginBottom: 10,
  },
  contactItemDark: {
    backgroundColor: '#0f172a',
  },
  contactImage: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginRight: 12,
  },
  contactImagePlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  contactImagePlaceholderDark: {
    backgroundColor: '#0f172a',
  },
  contactInfo: {
    flex: 1,
  },
  contactName: {
    fontFamily: 'Inter_500Medium',
    fontSize: 16,
    color: '#0f172a',
  },
  contactEmail: {
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
    color: '#64748b',
    marginTop: 2,
  },
  buttonContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 32,
    gap: 16,
    width: '100%',
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 12,
    backgroundColor: '#fee2e2',
    flex: 1,
  },
  deleteButtonDark: {
    backgroundColor: '#450a0a',
  },
  deleteButtonText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 16,
    color: '#ef4444',
    marginLeft: 8,
  },
  saveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 12,
    backgroundColor: '#0891b2',
    flex: 1,
    shadowColor: '#0891b2',
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 4.65,
    elevation: 8,
  },
  saveButtonText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 16,
    color: '#ffffff',
    marginLeft: 8,
  },
  textLight: {
    color: '#f8fafc',
  },
  textMuted: {
    color: '#94a3b8',
  },
  noContactsMessage: {
    padding: 24,
    alignItems: 'center',
  },
  noContactsText: {
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
    color: '#64748b',
    textAlign: 'center',
  },
  buttonDisabled: {
    opacity: 0.5,
  },
});
