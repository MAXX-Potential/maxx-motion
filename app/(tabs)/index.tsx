import React from 'react';
import { StyleSheet, View, TouchableOpacity, ScrollView, Text, ImageBackground, ActivityIndicator } from 'react-native';
import { useEffect, useState } from 'react';
import { ThemedView } from '@/components/ThemedView';
import { ThemedText } from '@/components/ThemedText';
import { useAuth } from '@/lib/auth';
import { useUser } from '@/contexts/UserContext';
import { LinearGradient } from 'expo-linear-gradient';
import { supabase } from '@/lib/supabase';

// Team interface for leaderboard
interface Team {
  id: string;
  rank: number;
  name: string;
  members: number;
  totalMinutes: number;
  minutesPerMember: number;
  isUserTeam: boolean;
}

// Activity interface for recent activities
interface Activity {
  id: string;
  type: string;
  time: string;
  duration: number;
  source: string;
  color: string;
  initial: string;
}

// User progress interface
interface UserProgress {
  current: number;
  target: number;
  currentMilestone: string;
  nextMilestone: string;
}

export default function DashboardScreen() {
  const { user } = useAuth();
  const { userProfile } = useUser();

  // State for real data
  const [userProgress, setUserProgress] = useState<UserProgress>({
    current: 0,
    target: 500,
    currentMilestone: 'Bronze (0 min)',
    nextMilestone: 'Silver (250 min)'
  });
  const [teams, setTeams] = useState<Team[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [userTeamId, setUserTeamId] = useState<string | null>(null);

  useEffect(() => {
    console.log('📱 Dashboard loaded', {
      userId: user?.id,
      email: user?.email,
      hasProfile: !!userProfile
    });

    if (user) {
      fetchDashboardData();
    }
  }, [user, userProfile]);

  const fetchDashboardData = async () => {
    if (!user) return;

    try {
      setLoading(true);

      // Fetch data in parallel
      await Promise.all([
        fetchUserProgress(),
        fetchTeamLeaderboard(),
        fetchRecentActivities()
      ]);
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchUserProgress = async () => {
    if (!user) return;

    try {
      // Get the current active event
      const { data: activeEvent, error: eventError } = await supabase
        .from('events')
        .select('id')
        .eq('status', 'Active')
        .single();

      if (eventError || !activeEvent) {
        console.log('No active event found');
        return;
      }

      // Get user's total minutes for this event
      const { data: activities, error: activitiesError } = await supabase
        .from('activities')
        .select('activity_minutes')
        .eq('user_id', user.id)
        .eq('event_id', activeEvent.id);

      if (activitiesError) {
        console.error('Error fetching user activities:', activitiesError);
        return;
      }

      const totalMinutes = activities?.reduce((sum, activity) => sum + activity.activity_minutes, 0) || 0;

      // Get milestones for this event
      const { data: milestones, error: milestonesError } = await supabase
        .from('milestones')
        .select('milestone_minutes, milestone_name')
        .eq('event_id', activeEvent.id)
        .order('milestone_minutes', { ascending: true });

      if (milestonesError) {
        console.error('Error fetching milestones:', milestonesError);
        return;
      }

      // Find current and next milestone
      let currentMilestone = 'Bronze (0 min)';
      let nextMilestone = 'Silver (250 min)';
      let target = 500;

      if (milestones && milestones.length > 0) {
        // Find the highest milestone achieved
        const achievedMilestones = milestones.filter(m => totalMinutes >= m.milestone_minutes);
        const nextMilestones = milestones.filter(m => totalMinutes < m.milestone_minutes);

        if (achievedMilestones.length > 0) {
          const current = achievedMilestones[achievedMilestones.length - 1];
          currentMilestone = `${current.milestone_name} (${current.milestone_minutes} min)`;
        }

        if (nextMilestones.length > 0) {
          const next = nextMilestones[0];
          nextMilestone = `${next.milestone_name} (${next.milestone_minutes} min)`;
          target = next.milestone_minutes;
        } else {
          // User has achieved all milestones
          const lastMilestone = milestones[milestones.length - 1];
          currentMilestone = `${lastMilestone.milestone_name} (${lastMilestone.milestone_minutes} min)`;
          nextMilestone = 'All milestones achieved!';
          target = lastMilestone.milestone_minutes;
        }
      }

      setUserProgress({
        current: totalMinutes,
        target,
        currentMilestone,
        nextMilestone
      });
    } catch (error) {
      console.error('Error in fetchUserProgress:', error);
    }
  };

  const fetchTeamLeaderboard = async () => {
    if (!user) return;

    try {
      // Get the current active event
      const { data: activeEvent, error: eventError } = await supabase
        .from('events')
        .select('id')
        .eq('status', 'Active')
        .single();

      if (eventError || !activeEvent) {
        console.log('No active event found for team leaderboard');
        setTeams([]);
        return;
      }

      // Get all teams for this event
      const { data: eventTeams, error: teamsError } = await supabase
        .from('teams')
        .select('id, team_name')
        .eq('event_id', activeEvent.id);

      if (teamsError) {
        console.error('Error fetching teams:', teamsError);
        setTeams([]);
        return;
      }

      if (!eventTeams || eventTeams.length === 0) {
        setTeams([]);
        return;
      }

      // Get user's team
      const { data: userTeamMembership, error: membershipError } = await supabase
        .from('team_members')
        .select('team_id')
        .eq('user_id', user.id)
        .in('team_id', eventTeams.map(t => t.id))
        .single();

      const userTeamId = userTeamMembership?.team_id || null;
      setUserTeamId(userTeamId);

      // Calculate team statistics
      const teamsWithStats = await Promise.all(eventTeams.map(async (team) => {
        // Get team members count
        const { data: membersData, error: membersError } = await supabase
          .from('team_members')
          .select('id', { count: 'exact' })
          .eq('team_id', team.id);

        const memberCount = membersError ? 0 : (membersData?.length || 0);

        // Get team member user IDs
        const { data: teamMemberIds, error: teamMembersError } = await supabase
          .from('team_members')
          .select('user_id')
          .eq('team_id', team.id);

        let totalMinutes = 0;
        if (!teamMembersError && teamMemberIds && teamMemberIds.length > 0) {
          const userIds = teamMemberIds.map(m => m.user_id);

          // Get activities for these users
          const { data: activities, error: activitiesError } = await supabase
            .from('activities')
            .select('activity_minutes')
            .eq('event_id', activeEvent.id)
            .in('user_id', userIds);

          if (!activitiesError && activities) {
            totalMinutes = activities.reduce((sum, activity) => sum + activity.activity_minutes, 0);
          }
        }

        const minutesPerMember = memberCount > 0 ? Math.round(totalMinutes / memberCount) : 0;

        return {
          id: team.id,
          rank: 0, // Will be set after sorting
          name: team.team_name,
          members: memberCount,
          totalMinutes,
          minutesPerMember,
          isUserTeam: team.id === userTeamId
        };
      }));

      // Sort by total minutes and assign ranks
      const sortedTeams = teamsWithStats
        .sort((a, b) => b.totalMinutes - a.totalMinutes)
        .map((team, index) => ({
          ...team,
          rank: index + 1
        }));

      setTeams(sortedTeams);
    } catch (error) {
      console.error('Error in fetchTeamLeaderboard:', error);
      setTeams([]);
    }
  };

  const fetchRecentActivities = async () => {
    if (!user) return;

    try {
      // Get the current active event
      const { data: activeEvent, error: eventError } = await supabase
        .from('events')
        .select('id')
        .eq('status', 'Active')
        .single();

      if (eventError || !activeEvent) {
        console.log('No active event found for recent activities');
        setActivities([]);
        return;
      }

      // Get user's recent activities
      const { data: userActivities, error: activitiesError } = await supabase
        .from('activities')
        .select('id, activity_type, activity_minutes, activity_date, activity_source')
        .eq('user_id', user.id)
        .eq('event_id', activeEvent.id)
        .order('activity_date', { ascending: false })
        .limit(5);

      if (activitiesError) {
        console.error('Error fetching recent activities:', activitiesError);
        setActivities([]);
        return;
      }

      if (!userActivities || userActivities.length === 0) {
        setActivities([]);
        return;
      }

      // Transform activities to match the interface
      const transformedActivities: Activity[] = userActivities.map((activity, index) => {
        const activityType = activity.activity_type;
        const initial = activityType.charAt(0).toUpperCase();

        // Generate color based on activity type
        const colors = ['#4CAF50', '#FF9800', '#9C27B0', '#2196F3', '#F44336'];
        const color = colors[index % colors.length];

        // Format the date
        const activityDate = new Date(activity.activity_date);
        const today = new Date();
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);

        let timeDisplay = '';
        if (activityDate.toDateString() === today.toDateString()) {
          timeDisplay = 'Today';
        } else if (activityDate.toDateString() === yesterday.toDateString()) {
          timeDisplay = 'Yesterday';
        } else {
          timeDisplay = activityDate.toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric'
          });
        }

        return {
          id: activity.id,
          type: activityType,
          time: timeDisplay,
          duration: activity.activity_minutes,
          source: activity.activity_source === 'manual' ? 'Manual' : activity.activity_source,
          color,
          initial
        };
      });

      setActivities(transformedActivities);
    } catch (error) {
      console.error('Error in fetchRecentActivities:', error);
      setActivities([]);
    }
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#2196F3" />
          <ThemedText style={styles.loadingText}>Loading dashboard...</ThemedText>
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
            <ThemedText style={styles.headerTitle}>MAXX Motion</ThemedText>
            <View style={styles.userIcon}>
              <ThemedText style={styles.userIconText}>U</ThemedText>
            </View>
          </View>
          <View style={styles.headerContent}>
            <ThemedText style={styles.pageTitle}>Dashboard</ThemedText>
            <ThemedText style={styles.tagline}>Track your motion. Reach your potential.</ThemedText>
          </View>
        </LinearGradient>
      </ImageBackground>

      <ScrollView style={styles.scrollContent}>
        <ThemedView style={styles.section}>
          <ThemedText style={styles.sectionTitle}>Your Progress</ThemedText>
          <View style={styles.progressContainer}>
            <View style={styles.progressBar}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${(userProgress.current / userProgress.target) * 100}%` }
                ]}
              />
            </View>
            <ThemedText style={styles.progressText}>
              {userProgress.current} / {userProgress.target} min
            </ThemedText>
          </View>
          <ThemedText style={styles.milestoneText}>
            Current Milestone: {userProgress.currentMilestone}
          </ThemedText>
          <ThemedText style={styles.milestoneText}>
            Next Milestone: {userProgress.nextMilestone}
          </ThemedText>
          <TouchableOpacity style={styles.shareButton}>
            <ThemedText style={styles.shareButtonText}>Share</ThemedText>
          </TouchableOpacity>
          <ThemedText type="subtitle">Your Activity</ThemedText>
          <Text style={styles.comingSoon}>Activity summary coming soon</Text>
        </ThemedView>

        {/* Team Leaderboard Section */}
        <ThemedView style={styles.section}>
          <ThemedText style={styles.sectionTitle}>Team Leaderboard</ThemedText>
          {teams.map(team => (
            <View
              key={team.id}
              style={[
                styles.teamItem,
                team.isUserTeam && styles.userTeamItem
              ]}
            >
              <View style={[styles.rankContainer, { backgroundColor: getRankColor(team.rank) }]}>
                <ThemedText style={styles.rankText}>{team.rank}</ThemedText>
              </View>
              <View style={styles.teamDetails}>
                <ThemedText style={styles.teamName}>
                  {team.name} {team.isUserTeam && "(Your Team)"}
                </ThemedText>
                <ThemedText style={styles.teamSubtext}>
                  {team.members} members • {team.totalMinutes} minutes
                </ThemedText>
              </View>
              <ThemedText style={styles.teamMetric}>
                {team.minutesPerMember} min/member
              </ThemedText>
            </View>
          ))}
          <ThemedText type="subtitle">Your Team</ThemedText>
          <Text style={styles.comingSoon}>Team summary coming soon</Text>
        </ThemedView>

        {/* Recent Activities Section */}
        <ThemedView style={styles.section}>
          <ThemedText style={styles.sectionTitle}>Recent Activities</ThemedText>
          {activities.map(activity => (
            <View key={activity.id} style={styles.activityItem}>
              <View style={[styles.activityIcon, { backgroundColor: activity.color }]}>
                <ThemedText style={styles.activityInitial}>{activity.initial}</ThemedText>
              </View>
              <View style={styles.activityDetails}>
                <ThemedText style={styles.activityType}>{activity.type}</ThemedText>
                <ThemedText style={styles.activityTime}>{activity.time} • {activity.duration} minutes</ThemedText>
              </View>
              <ThemedText style={styles.activitySource}>{activity.source}</ThemedText>
            </View>
          ))}
          <ThemedText type="subtitle">Recent Achievements</ThemedText>
          <Text style={styles.comingSoon}>Achievements coming soon</Text>
        </ThemedView>

        {/* Floating Action Button */}
        <TouchableOpacity style={styles.fab}>
          <ThemedText style={styles.fabIcon}>+</ThemedText>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

// Helper function to get color based on rank
function getRankColor(rank: number): string {
  switch (rank) {
    case 1:
      return '#2196F3'; // Blue for first place
    case 2:
      return '#2196F3'; // Blue for second place
    case 3:
      return '#2196F3'; // Blue for third place
    case 4:
      return '#2196F3'; // Blue for fourth place
    default:
      return '#F5F5F5';
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  scrollContent: {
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
  section: {
    padding: 16,
    marginBottom: 16,
    backgroundColor: '#fff',
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
    marginHorizontal: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 16,
    color: '#333',
  },
  progressContainer: {
    marginBottom: 12,
  },
  progressBar: {
    height: 24,
    backgroundColor: '#E0E0E0',
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#4CAF50',
    borderRadius: 12,
  },
  progressText: {
    textAlign: 'center',
    fontWeight: '600',
    color: '#333',
  },
  milestoneText: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
  },
  shareButton: {
    alignSelf: 'flex-end',
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: '#F5F5F5',
    borderRadius: 16,
    marginTop: 8,
  },
  shareButtonText: {
    fontSize: 12,
    color: '#757575',
  },
  teamItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 0,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  userTeamItem: {
    backgroundColor: '#F9F9F9',
  },
  rankContainer: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  rankText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
  },
  teamDetails: {
    flex: 1,
  },
  teamName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#333',
  },
  teamSubtext: {
    fontSize: 12,
    color: '#666',
  },
  teamMetric: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2196F3',
  },
  activityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  activityIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  activityInitial: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  activityDetails: {
    flex: 1,
  },
  activityType: {
    fontSize: 15,
    fontWeight: '500',
    color: '#333',
  },
  activityTime: {
    fontSize: 12,
    color: '#666',
  },
  activitySource: {
    fontSize: 12,
    color: '#757575',
  },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#2196F3',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 3,
  },
  fabIcon: {
    fontSize: 24,
    color: '#fff',
    fontWeight: '600',
  },
  comingSoon: {
    fontSize: 14,
    color: '#888',
    fontStyle: 'italic',
    textAlign: 'center',
    marginTop: 8,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#fff',
  },
  loadingText: {
    marginTop: 10,
    color: '#333',
  },
});