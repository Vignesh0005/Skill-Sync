import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';

// Auto-detect the dev backend host from Expo Metro's bundle URL.
// In dev, RN's SourceCode.scriptURL looks like:
//   http://192.168.1.6:8081/index.bundle?platform=ios&dev=true
// We extract the host part so the API always points at the same machine that
// is serving the JS bundle - which is where the FastAPI backend runs.
// This means switching Wi-Fi networks "just works" without editing anything.
const getMetroHost = (): string | null => {
  try {
    const scriptURL: string =
      (NativeModules as any)?.SourceCode?.scriptURL || '';
    const match = scriptURL.match(/\/\/([^/:]+)(?::\d+)?\//);
    return match ? match[1] : null;
  } catch {
    return null;
  }
};

const getApiBaseUrl = (): string => {
  // Highest priority: explicit override via env (only set this if you really
  // need to point at a remote server).
  const envUrl = (process.env.EXPO_PUBLIC_API_URL || '').trim();
  if (envUrl) return envUrl;

  if (__DEV__) {
    const host = getMetroHost();
    if (host) return `http://${host}:8000`;

    // Sensible fallbacks if scriptURL isn't available yet (e.g. web).
    if (Platform.OS === 'android') return 'http://10.0.2.2:8000';
    return 'http://localhost:8000';
  }

  return 'https://your-production-api.com';
};

const API_BASE_URL = getApiBaseUrl();

const USE_MOCK_API =
  (process.env.EXPO_PUBLIC_USE_MOCK_API ?? 'true') === 'true';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 10000,
});

// Add token to requests
api.interceptors.request.use(
  async (config) => {
    try {
      const token = await AsyncStorage.getItem('token');
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } catch (error) {
      console.error('Error getting token:', error);
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Handle token expiration
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error.response?.status === 401) {
      try {
        await AsyncStorage.removeItem('token');
        // Navigation will be handled by AuthContext
      } catch (storageError) {
        console.error('Error removing token:', storageError);
      }
    }
    return Promise.reject(error);
  }
);

// Simple mock implementations for frontend-only demo usage when backend is off.
if (USE_MOCK_API) {
  const MOCK_PROFILE_KEY = 'mockProfile';

  const getMockProfile = async () => {
    try {
      const raw = await AsyncStorage.getItem(MOCK_PROFILE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore parse errors and fall through to defaults
    }
    return {
      full_name: 'Demo User',
      career_goal: 'Software Engineer',
      hours_per_week: 8,
      email: 'demo@example.com',
    };
  };

  const setMockProfile = async (profile: {
    full_name?: string;
    career_goal?: string;
    hours_per_week?: number;
  }) => {
    const current = await getMockProfile();
    const merged = { ...current, ...profile };
    await AsyncStorage.setItem(MOCK_PROFILE_KEY, JSON.stringify(merged));
    return merged;
  };

  const getSkillsForGoal = (career_goal?: string) => {
    switch (career_goal) {
      case 'Frontend Developer':
        return ['HTML & CSS', 'JavaScript', 'React'];
      case 'Backend Developer':
        return ['Python', 'APIs', 'Databases'];
      case 'Data Scientist':
        return ['Python', 'Statistics', 'Machine Learning'];
      case 'Full Stack Developer':
        return ['JavaScript', 'React', 'Node.js', 'Databases'];
      case 'Software Engineer':
      default:
        return ['Data Structures', 'Algorithms', 'System Design'];
    }
  };

  const getSkillGapsForGoal = (career_goal?: string) => {
    const base = getSkillsForGoal(career_goal);
    return base.map((skill, index) => {
      const target = 5;
      const current = Math.max(1, 5 - (index + 2));
      const gap = target - current;

      let priority: 'High' | 'Medium' | 'Low' = 'Medium';
      if (gap >= 3) priority = 'High';
      else if (gap <= 1) priority = 'Low';

      return {
        skill_name: skill,
        current_level: current,
        target_level: target,
        gap,
        priority,
      };
    });
  };

  const originalGet = api.get.bind(api);
  const originalPost = api.post.bind(api);
  const originalPut = api.put.bind(api);

  api.get = async (url, config) => {
    const profile = await getMockProfile();

    switch (url) {
      case '/api/dashboard':
        return {
          data: {
            user: {
              full_name: profile.full_name,
              email: profile.email,
              career_goal: profile.career_goal,
            },
            progress_summary: {
              total_assessments: 3,
              skills_assessed: getSkillsForGoal(profile.career_goal).length,
            },
            career_readiness: {
              score: 72,
              completed_skills: 3,
              total_skills: getSkillsForGoal(profile.career_goal).length,
            },
            skill_gaps: getSkillGapsForGoal(profile.career_goal),
          },
        } as any;

      case '/api/learning-path':
        return {
          data: {
            total_weeks: 4,
            weekly_paths: getSkillsForGoal(profile.career_goal).map(
              (skill, index) => ({
                week_number: index + 1,
                skill_name: skill,
                estimated_hours: 5,
                status: index === 0 ? 'in_progress' : 'not_started',
              })
            ),
          },
        } as any;

      case '/api/assessment/skills':
        return {
          data: getSkillsForGoal(profile.career_goal),
        } as any;

      case '/api/profile':
        return {
          data: {
            full_name: profile.full_name,
            career_goal: profile.career_goal,
            hours_per_week: profile.hours_per_week,
          },
        } as any;

      case '/api/auth/me':
        return {
          data: {
            id: 1,
            email: profile.email,
            full_name: profile.full_name,
            career_goal: profile.career_goal,
            hours_per_week: profile.hours_per_week,
          },
        } as any;

      default:
        // Handle dynamic question endpoint: /api/assessment/questions/:skillName
        if (url.startsWith('/api/assessment/questions/')) {
          const skillName = decodeURIComponent(url.split('/').pop() || 'Skill');
          return {
            data: [
              {
                id: 1,
                question_text: `What is ${skillName}?`,
                options: [
                  { id: 1, text: `It is a key part of your ${profile.career_goal || 'career'} path.` },
                  { id: 2, text: 'Something unrelated.' },
                ],
                difficulty: 1,
              },
              {
                id: 2,
                question_text: `How confident are you with ${skillName}?`,
                options: [
                  { id: 3, text: 'Very confident' },
                  { id: 4, text: 'Still learning' },
                ],
                difficulty: 2,
              },
            ],
          } as any;
        }

        return originalGet(url, config);
    }
  };

  api.post = async (url, data, config) => {
    switch (url) {
      case '/api/learning-path/generate':
        return api.get('/api/learning-path');

      case '/api/assessment/submit':
        return {
          data: {
            skill_name: data.skill_name,
            score: 75,
            level: 'Intermediate',
          },
        } as any;

      default:
        return originalPost(url, data, config);
    }
  };

  api.put = async (url, data, config) => {
    if (url === '/api/profile') {
      const updated = await setMockProfile({
        full_name: data.full_name,
        career_goal: data.career_goal,
        hours_per_week: data.hours_per_week,
      });
      return {
        data: updated,
      } as any;
    }

    return originalPut(url, data, config);
  };
}

export default api;

