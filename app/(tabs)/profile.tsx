import React, { useState, useEffect } from 'react';
import { StyleSheet, ActivityIndicator, Alert, View, ScrollView, ImageBackground, Text, TouchableOpacity, Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';

import { ThemedText } from '@/components/ThemedText';
import { ThemedView } from '@/components/ThemedView';
import { IconSymbol } from '@/components/ui/IconSymbol';
import { useAuth } from '@/lib/auth';
import { useUser } from '@/contexts/UserContext';

// Real data interfaces
interface ProfileData {
  name: string;
  joined: string;
  totalMinutes: number;
  rank: number;
  contribution_percentage: string;
  avatar_url: string;
}

interface ActivityData {
  id: string;
  type: string;
  date: string;
  minutes: number;
}

interface TeamData {
  id: string;
  name: string;
  role: string;
  joinedDate: string;
}

interface EventData {
  id: string;
  name: string;
  status: string;
  progress?: string;
  date?: string;
}

export default function ProfileScreen() {
  const { user } = useAuth();
  const { userProfile: userContextProfile } = useUser();
  const [loading, setLoading] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'activities' | 'teams' | 'events'>('activities');

  // State for real data
  const [profileData, setProfileData] = useState<ProfileData>({
    name: 'You',
    joined: new Date().toISOString(),
    totalMinutes: 0,
    rank: 0,
    contribution_percentage: '0%',
    avatar_url: 'https://ui-avatars.com/api/?name=YO&background=4CAF50'
  });
  const [activities, setActivities] = useState<ActivityData[]>([]);
  const [teams, setTeams] = useState<TeamData[]>([]);
  const [events, setEvents] = useState<EventData[]>([]);

  useEffect(() => {
    if (user) {
      fetchProfileData();
    } else {
      setDataLoading(false);
    }
  }, [user]);

  const fetchProfileData = async () => {
    if (!user) return;

    try {
      setDataLoading(true);

      // Fetch data in parallel
      await Promise.all([
        fetchUserProfile(),
        fetchUserActivities(),
        fetchUserTeams(),
        fetchUserEvents()
      ]);
    } catch (error) {
      console.error('Error fetching profile data:', error);
    } finally {
      setDataLoading(false);
    }
  };

  const fetchUserProfile = async () => {
    if (!user) return;

    try {
      // Get user's profile data
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('full_name, created_at, avatar_url')
        .eq('id', user.id)
        .single();

      if (profileError) {
        console.error('Error fetching profile:', profileError);
        return;
      }

      // Get the current active event
      const { data: activeEvent, error: eventError } = await supabase
        .from('events')
        .select('id')
        .eq('status', 'Active')
        .single();

      if (eventError || !activeEvent) {
        console.log('No active event found');
        // Set default profile data when no active event
        setProfileData({
          name: profile.full_name || 'You',
          joined: profile.created_at || new Date().toISOString(),
          totalMinutes: 0,
          rank: 0,
          contribution_percentage: '0%',
          avatar_url: profile.avatar_url || `https://ui-avatars.com/api/?name=${profile.full_name?.charAt(0) || 'Y'}&background=4CAF50`
        });
        return;
      }

      // Get user's total minutes for this event
      const { data: userActivities, error: activitiesError } = await supabase
        .from('activities')
        .select('activity_minutes')
        .eq('user_id', user.id)
        .eq('event_id', activeEvent.id);

      if (activitiesError) {
        console.error('Error fetching user activities:', activitiesError);
        return;
      }

      const totalMinutes = userActivities?.reduce((sum, activity) => sum + activity.activity_minutes, 0) || 0;

      // Get user's rank (this would need to be calculated based on all users in the event)
      const { data: allUserActivities, error: allActivitiesError } = await supabase
        .from('activities')
        .select('user_id, activity_minutes')
        .eq('event_id', activeEvent.id);

      if (!allActivitiesError && allUserActivities) {
        // Calculate total minutes per user
        const userTotals = new Map<string, number>();
        allUserActivities.forEach(activity => {
          const current = userTotals.get(activity.user_id) || 0;
          userTotals.set(activity.user_id, current + activity.activity_minutes);
        });

        // Sort users by total minutes and find user's rank
        const sortedUsers = Array.from(userTotals.entries())
          .sort(([, a], [, b]) => b - a);

        const userRank = sortedUsers.findIndex(([userId]) => userId === user.id) + 1;

        // Calculate contribution percentage (user's minutes vs team total)
        let contributionPercentage = '0%';
        try {
          const { data: userTeamMembership, error: membershipError } = await supabase
            .from('team_members')
            .select('team_id')
            .eq('user_id', user.id)
            .single();

          if (!membershipError && userTeamMembership) {
            const { data: teamMemberIds, error: teamMembersError } = await supabase
              .from('team_members')
              .select('user_id')
              .eq('team_id', userTeamMembership.team_id);

            if (!teamMembersError && teamMemberIds && teamMemberIds.length > 0) {
              const teamUserIds = teamMemberIds.map(m => m.user_id);
              const teamActivities = allUserActivities.filter(a => teamUserIds.includes(a.user_id));
              const teamTotal = teamActivities.reduce((sum, a) => sum + a.activity_minutes, 0);

              if (teamTotal > 0) {
                contributionPercentage = `${((totalMinutes / teamTotal) * 100).toFixed(1)}%`;
              }
            }
          }
        } catch (error) {
          console.log('User not in a team or error calculating contribution:', error);
          contributionPercentage = '0%';
        }

        setProfileData({
          name: profile.full_name || 'You',
          joined: profile.created_at || new Date().toISOString(),
          totalMinutes,
          rank: userRank,
          contribution_percentage: contributionPercentage,
          avatar_url: profile.avatar_url || `https://ui-avatars.com/api/?name=${profile.full_name?.charAt(0) || 'Y'}&background=4CAF50`
        });
      }
    } catch (error) {
      console.error('Error in fetchUserProfile:', error);
    }
  };

  const fetchUserActivities = async () => {
    if (!user) return;

    try {
      // Get the current active event
      const { data: activeEvent, error: eventError } = await supabase
        .from('events')
        .select('id')
        .eq('status', 'Active')
        .single();

      if (eventError || !activeEvent) {
        console.log('No active event found for activities');
        setActivities([]);
        return;
      }

      // Get user's recent activities
      const { data: userActivities, error: activitiesError } = await supabase
        .from('activities')
        .select('id, activity_type, activity_minutes, activity_date')
        .eq('user_id', user.id)
        .eq('event_id', activeEvent.id)
        .order('activity_date', { ascending: false })
        .limit(10);

      if (activitiesError) {
        console.error('Error fetching user activities:', activitiesError);
        setActivities([]);
        return;
      }

      if (!userActivities || userActivities.length === 0) {
        setActivities([]);
        return;
      }

      // Transform activities to match the interface
      const transformedActivities: ActivityData[] = userActivities.map(activity => ({
        id: activity.id,
        type: activity.activity_type,
        date: new Date(activity.activity_date).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric'
        }),
        minutes: activity.activity_minutes
      }));

      setActivities(transformedActivities);
    } catch (error) {
      console.error('Error in fetchUserActivities:', error);
      setActivities([]);
    }
  };

  const fetchUserTeams = async () => {
    if (!user) return;

    try {
      // Get user's team memberships
      const { data: teamMemberships, error: membershipsError } = await supabase
        .from('team_members')
        .select(`
          team_id,
          joined_at,
          teams!inner(
            id,
            team_name,
            events!inner(
              id,
              name,
              status
            )
          )
        `)
        .eq('user_id', user.id);

      if (membershipsError) {
        console.error('Error fetching team memberships:', membershipsError);
        setTeams([]);
        return;
      }

      if (!teamMemberships || teamMemberships.length === 0) {
        setTeams([]);
        return;
      }

      // Transform team data
      const transformedTeams: TeamData[] = teamMemberships.map(membership => {
        const team = membership.teams as any; // Type assertion to handle Supabase response
        return {
          id: team.id,
          name: team.team_name,
          role: 'Member', // Could be enhanced to check if user is captain
          joinedDate: new Date(membership.joined_at).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric'
          })
        };
      });

      setTeams(transformedTeams);
    } catch (error) {
      console.error('Error in fetchUserTeams:', error);
      setTeams([]);
    }
  };

  const fetchUserEvents = async () => {
    if (!user) return;

    try {
      // Get user's event registrations
      const { data: eventRegistrations, error: registrationsError } = await supabase
        .from('event_registrations')
        .select(`
          event_id,
          registered_at,
          events!inner(
            id,
            name,
            status,
            start_date,
            end_date
          )
        `)
        .eq('user_id', user.id)
        .order('registered_at', { ascending: false });

      if (registrationsError) {
        console.error('Error fetching event registrations:', registrationsError);
        setEvents([]);
        return;
      }

      if (!eventRegistrations || eventRegistrations.length === 0) {
        setEvents([]);
        return;
      }

      // Transform event data
      const transformedEvents: EventData[] = await Promise.all(eventRegistrations.map(async (registration) => {
        const event = registration.events as any; // Type assertion to handle Supabase response

        // Calculate progress for active events
        let progress: string | undefined;
        if (event.status === 'Active') {
          const { data: userActivities } = await supabase
            .from('activities')
            .select('activity_minutes')
            .eq('user_id', user.id)
            .eq('event_id', event.id);

          const totalMinutes = userActivities?.reduce((sum, activity) => sum + activity.activity_minutes, 0) || 0;

          // Get milestones to calculate progress percentage
          const { data: milestones } = await supabase
            .from('milestones')
            .select('milestone_minutes')
            .eq('event_id', event.id)
            .order('milestone_minutes', { ascending: true });

          if (milestones && milestones.length > 0) {
            const maxMilestone = milestones[milestones.length - 1].milestone_minutes;
            const progressPercentage = Math.min((totalMinutes / maxMilestone) * 100, 100);
            progress = `${progressPercentage.toFixed(0)}%`;
          }
        }

        return {
          id: event.id,
          name: event.name,
          status: event.status,
          progress,
          date: event.status === 'Upcoming' ? new Date(event.start_date).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric'
          }) : undefined
        };
      }));

      setEvents(transformedEvents);
    } catch (error) {
      console.error('Error in fetchUserEvents:', error);
      setEvents([]);
    }
  };

  const handleLogout = async () => {
    try {
      setLoading(true);

      // Force navigation to home page before signing out
      setTimeout(() => {
        // Navigate using window.location for a full reset of the app state
        if (typeof window !== 'undefined') {
          window.location.href = '/';
        } else {
          // Fallback for native
          router.replace('/');
        }
      }, 100);

      // Sign out
      const { error } = await supabase.auth.signOut();

      if (error) {
        Alert.alert('Error', error.message);
      }
    } catch (error: any) {
      Alert.alert('Error', error.message);
      setLoading(false);
    }
  };

  const ActivityCard = ({ activity }: { activity: ActivityData }) => (
    <ThemedView style={styles.activityCard}>
      <View style={styles.activityIconContainer}>
        <ThemedText style={styles.activityIcon}>
          {activity.type.charAt(0)}
        </ThemedText>
      </View>
      <View style={styles.activityInfo}>
        <ThemedText style={styles.activityTitle}>{activity.type}</ThemedText>
        <ThemedText style={styles.activityDetails}>
          {activity.date} • {activity.minutes} minutes
        </ThemedText>
      </View>
      <TouchableOpacity style={styles.editButton}>
        <IconSymbol name="pencil" size={18} color="#666666" />
      </TouchableOpacity>
    </ThemedView>
  );

  const TeamCard = ({ team }: { team: TeamData }) => (
    <ThemedView style={styles.teamCard}>
      <View style={styles.teamIconContainer}>
        <ThemedText style={styles.teamIcon}>
          {team.name.split(' ').map(n => n[0]).join('')}
        </ThemedText>
      </View>
      <View style={styles.teamInfo}>
        <ThemedText style={styles.teamName}>{team.name}</ThemedText>
        <ThemedText style={styles.teamDetails}>
          {team.role} • Joined {team.joinedDate}
        </ThemedText>
      </View>
    </ThemedView>
  );

  const EventCard = ({ event }: { event: EventData }) => (
    <ThemedView style={styles.eventCard}>
      <View style={styles.eventHeader}>
        <ThemedText style={styles.eventTitle}>{event.name}</ThemedText>
        <View style={[
          styles.eventStatusBadge,
          event.status === 'Active' ? styles.activeEventBadge : styles.upcomingEventBadge
        ]}>
          <ThemedText style={styles.eventStatusText}>{event.status}</ThemedText>
        </View>
      </View>
      <ThemedText style={styles.eventDetails}>
        {'progress' in event && event.progress ? `Progress: ${event.progress}` : `Date: ${event.date}`}
      </ThemedText>
    </ThemedView>
  );

  if (!user) {
    return (
      <View style={styles.container}>
        <View style={styles.loadingContainer}>
          <ThemedText style={styles.loadingText}>Please log in to view your profile</ThemedText>
        </View>
      </View>
    );
  }

  if (dataLoading) {
    return (
      <View style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#2196F3" />
          <ThemedText style={styles.loadingText}>Loading profile...</ThemedText>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ImageBackground
        source={require('@/assets/images/gym-equipment.png')}
        style={styles.headerBackground}
        resizeMode="cover"
      >
        <LinearGradient
          colors={['rgba(196, 30, 58, 0.9)', 'rgba(128, 128, 128, 0.85)']}
          locations={[0, 0.5]}
          style={styles.headerOverlay}
        >
          <View style={styles.header}>
            <Text style={styles.headerTitle}>MAXX Motion</Text>
            <View style={styles.userIcon}>
              <Text style={styles.userIconText}>U</Text>
            </View>
          </View>
          <View style={styles.headerContent}>
            <Text style={styles.pageTitle}>My Profile</Text>
            <Text style={styles.tagline}>Track your motion. Reach your potential.</Text>
          </View>
        </LinearGradient>
      </ImageBackground>

      <ThemedView style={styles.profileCard}>
        <View style={styles.profileHeader}>
          <View style={styles.profileAvatar}>
            <Text style={styles.profileAvatarText}>
              {profileData.name.split(' ').map(n => n[0]).join('').toUpperCase()}
            </Text>
          </View>
          <View style={styles.profileInfo}>
            <Text style={styles.profileName}>{profileData.name}</Text>
            <Text style={styles.profileDetails}>
              Member since {new Date(profileData.joined).toLocaleDateString('en-US', {
                month: 'long',
                day: 'numeric',
                year: 'numeric'
              })}
            </Text>
            <View style={styles.badgeContainer}>
              <View style={styles.rankBadge}>
                <Text style={styles.rankText}>Rank #{profileData.rank}</Text>
              </View>
              <View style={styles.minutesBadge}>
                <Text style={styles.minutesText}>{profileData.totalMinutes} mins</Text>
              </View>
              <View style={styles.contributionBadge}>
                <Text style={styles.contributionText}>{profileData.contribution_percentage}</Text>
              </View>
            </View>
          </View>
        </View>
      </ThemedView>

      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'activities' && styles.activeTab]}
          onPress={() => setActiveTab('activities')}
        >
          <Text style={[styles.tabText, activeTab === 'activities' && styles.activeTabText]}>
            ACTIVITIES
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'teams' && styles.activeTab]}
          onPress={() => setActiveTab('teams')}
        >
          <Text style={[styles.tabText, activeTab === 'teams' && styles.activeTabText]}>
            TEAMS
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'events' && styles.activeTab]}
          onPress={() => setActiveTab('events')}
        >
          <Text style={[styles.tabText, activeTab === 'events' && styles.activeTabText]}>
            EVENTS
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.content}>
        <View style={styles.contentContainer}>
          {activeTab === 'activities' && (
            <View>
              <View style={styles.sectionHeader}>
                <ThemedText style={styles.sectionTitle}>Activity History</ThemedText>
              </View>

              {activities.length > 0 ? (
                activities.map(activity => (
                  <ActivityCard key={activity.id} activity={activity} />
                ))
              ) : (
                <ThemedText style={styles.emptyStateText}>No activities found</ThemedText>
              )}
            </View>
          )}

          {activeTab === 'teams' && (
            <View>
              <View style={styles.sectionHeader}>
                <ThemedText style={styles.sectionTitle}>My Teams</ThemedText>
              </View>

              {teams.length > 0 ? (
                teams.map(team => (
                  <TeamCard key={team.id} team={team} />
                ))
              ) : (
                <ThemedText style={styles.emptyStateText}>No teams found</ThemedText>
              )}
            </View>
          )}

          {activeTab === 'events' && (
            <View>
              <View style={styles.sectionHeader}>
                <ThemedText style={styles.sectionTitle}>Events</ThemedText>
              </View>

              {events.length > 0 ? (
                events.map(event => (
                  <EventCard key={event.id} event={event} />
                ))
              ) : (
                <ThemedText style={styles.emptyStateText}>No events found</ThemedText>
              )}
            </View>
          )}
        </View>

        <View style={styles.logoutContainer}>
          <TouchableOpacity
            style={styles.logoutButton}
            onPress={handleLogout}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <View style={styles.logoutButtonContent}>
                <IconSymbol name="rectangle.portrait.and.arrow.right" color="#FFFFFF" size={18} />
                <Text style={styles.logoutText}>Sign Out</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  headerBackground: {
    height: 300,
  },
  headerOverlay: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    zIndex: 1,
  },
  headerTitle: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '600',
  },
  userIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  userIconText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#C41E3A',
  },
  headerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 40,
  },
  pageTitle: {
    fontSize: 32,
    fontWeight: '700',
    color: '#fff',
    textAlign: 'center',
    marginBottom: 8,
  },
  tagline: {
    fontSize: 16,
    color: 'rgba(255, 255, 255, 0.8)',
    textAlign: 'center',
  },
  profileCard: {
    backgroundColor: 'white',
    borderRadius: 12,
    margin: 16,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  profileAvatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#4CAF50',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  profileAvatarText: {
    color: 'white',
    fontSize: 24,
    fontWeight: 'bold',
  },
  profileInfo: {
    flex: 1,
  },
  profileName: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  profileDetails: {
    fontSize: 14,
    color: '#666',
    marginBottom: 8,
  },
  badgeContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 4,
    gap: 8,
  },
  rankBadge: {
    backgroundColor: '#FFF5F5',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
  },
  rankText: {
    color: '#C41E3A',
    fontSize: 12,
    fontWeight: '600',
  },
  minutesBadge: {
    backgroundColor: '#E3F2FD',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
  },
  minutesText: {
    color: '#2196F3',
    fontSize: 12,
    fontWeight: '600',
  },
  contributionBadge: {
    backgroundColor: '#E8F5E9',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
  },
  contributionText: {
    color: '#4CAF50',
    fontSize: 12,
    fontWeight: '600',
  },
  tabContainer: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
    backgroundColor: '#fff',
  },
  tab: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
  },
  activeTab: {
    borderBottomWidth: 2,
    borderBottomColor: '#2196F3',
  },
  tabText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#757575',
  },
  activeTabText: {
    color: '#2196F3',
  },
  content: {
    flex: 1,
    backgroundColor: '#fff',
  },
  contentContainer: {
    padding: 16,
    paddingBottom: 32,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333333',
  },
  activityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    padding: 14,
    borderRadius: 10,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  activityIconContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#2196F3',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  activityIcon: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
  },
  activityInfo: {
    flex: 1,
  },
  activityTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333333',
    marginBottom: 2,
  },
  activityDetails: {
    fontSize: 14,
    color: '#666666',
  },
  editButton: {
    padding: 8,
  },
  teamCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    padding: 14,
    borderRadius: 10,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  teamIconContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#4CAF50',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  teamIcon: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
  },
  teamInfo: {
    flex: 1,
  },
  teamName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333333',
    marginBottom: 2,
  },
  teamDetails: {
    fontSize: 14,
    color: '#666666',
  },
  eventCard: {
    backgroundColor: 'white',
    padding: 16,
    borderRadius: 10,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  eventHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  eventTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333333',
  },
  eventStatusBadge: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  activeEventBadge: {
    backgroundColor: '#4CAF50',
  },
  upcomingEventBadge: {
    backgroundColor: '#FFC107',
  },
  eventStatusText: {
    color: 'white',
    fontSize: 12,
    fontWeight: 'bold',
  },
  eventDetails: {
    fontSize: 14,
    color: '#666666',
  },
  logoutContainer: {
    padding: 16,
    marginBottom: 40,
  },
  logoutButton: {
    backgroundColor: '#C41E3A',
    borderRadius: 8,
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    marginLeft: 8,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#fff',
  },
  loadingText: {
    marginTop: 10,
    color: '#2196F3',
  },
  emptyStateText: {
    textAlign: 'center',
    color: '#999',
    fontStyle: 'italic',
    marginTop: 20,
    fontSize: 16,
  },
}); 