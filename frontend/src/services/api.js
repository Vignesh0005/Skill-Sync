import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

const USE_MOCK_API =
  (import.meta.env.VITE_USE_MOCK_API ?? 'true') === 'true';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Add token to requests
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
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
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

// Simple mock implementations for frontend-only demo usage.
// These match the shapes your pages already expect.
if (USE_MOCK_API) {
  const MOCK_PROFILE_KEY = 'mockProfile';

  const getMockProfile = () => {
    try {
      const raw = localStorage.getItem(MOCK_PROFILE_KEY);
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

  const setMockProfile = (profile) => {
    const current = getMockProfile();
    const merged = { ...current, ...profile };
    localStorage.setItem(MOCK_PROFILE_KEY, JSON.stringify(merged));
    return merged;
  };

  const getSkillsForGoal = (career_goal) => {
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

  const getSkillGapsForGoal = (career_goal) => {
    const base = getSkillsForGoal(career_goal);
    return base.map((skill, index) => {
      const target = 5;
      const current = Math.max(1, 5 - (index + 2)); // simple decreasing levels
      const gap = target - current;

      let priority = 'Medium';
      if (gap >= 3) priority = 'High';
      else if (gap <= 1) priority = 'Low';

      return {
        skill_name: skill,
        current_level: current,
        target_level: target,
        gap,
        priority,
        explanation: [
          `Important for your career goal: ${career_goal || 'Software Engineer'}.`,
          `Current level is ${current}/10, target is ${target}/10.`,
        ],
      };
    });
  };

  api.get = async (url) => {
    const profile = getMockProfile();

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
              completed_weeks: 4,
              total_weeks: 8,
              average_score: 78,
            },
            career_readiness: {
              score: 72,
              level: 'Growing',
            },
            skill_radar: getSkillsForGoal(profile.career_goal).map((skill, index) => ({
              skill,
              current_level: Math.max(1, 5 - (index + 1)),
              target_level: 5,
            })),
            skill_gaps: getSkillGapsForGoal(profile.career_goal),
          },
        };

      case '/api/learning-path':
        return {
          data: {
            total_weeks: 4,
            weekly_paths: [
              {
                week_number: 1,
                skill_name: 'JavaScript Fundamentals',
                estimated_hours: 6,
                status: 'in_progress',
                is_revised: false,
                explanation: [
                  'Strengthen core JavaScript concepts used throughout frontend development.',
                ],
                resources: [
                  {
                    type: 'course',
                    title: 'JavaScript Basics',
                    url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript',
                    estimated_hours: 3,
                  },
                  {
                    type: 'practice',
                    title: 'Beginner JS Challenges',
                    url: 'https://www.codewars.com',
                    estimated_hours: 3,
                  },
                ],
              },
              {
                week_number: 2,
                skill_name: 'React Essentials',
                estimated_hours: 6,
                status: 'not_started',
                is_revised: false,
                explanation: [
                  'Introduce core React patterns used in modern SPAs.',
                ],
                resources: [
                  {
                    type: 'video',
                    title: 'React Crash Course',
                    url: 'https://www.youtube.com',
                    estimated_hours: 3,
                  },
                ],
              },
            ],
          },
        };

      case '/api/assessment/skills':
        return {
          data: getSkillsForGoal(profile.career_goal),
        };

      case '/api/profile':
        return {
          data: {
            full_name: profile.full_name,
            career_goal: profile.career_goal,
            hours_per_week: profile.hours_per_week,
          },
        };

      case '/api/auth/me':
        return {
          data: {
            id: 1,
            email: profile.email,
            full_name: profile.full_name,
            career_goal: profile.career_goal,
          },
        };

      default:
        // For URLs with params like /api/assessment/questions/:skillName
        if (url.startsWith('/api/assessment/questions/')) {
          const skillName = decodeURIComponent(url.split('/').pop() || 'Skill');
          return {
            data: [
              {
                id: 1,
                question_text: `What is ${skillName}?`,
                options: [
                  { id: 1, text: 'A powerful skill you are learning.' },
                  { id: 2, text: 'Something completely unrelated.' },
                ],
              },
              {
                id: 2,
                question_text: `How confident are you with ${skillName}?`,
                options: [
                  { id: 3, text: 'Very confident' },
                  { id: 4, text: 'Still learning' },
                ],
              },
            ],
          };
        }

        console.warn('Mock API GET fallback for:', url);
        return { data: null };
    }
  };

  api.post = async (url, body) => {
    switch (url) {
      case '/api/learning-path/generate':
        // Reuse the same learning path mock
        return api.get('/api/learning-path');

      case '/api/learning-path/adapt':
        // Return a lightly "adapted" version with explanation
        return {
          data: {
            adapted_path: (await api.get('/api/learning-path')).data,
            explanation: [
              'Adapted based on your recent assessment scores.',
              'High-priority skills are scheduled earlier in the path.',
            ],
          },
        };

      case '/api/assessment/submit':
        return {
          data: {
            skill_name: body.skill_name,
            score: 75,
            level: 'Intermediate',
            strengths: ['Core concepts', 'Problem understanding'],
            improvements: ['Advanced patterns', 'Edge cases'],
          },
        };

      default:
        console.warn('Mock API POST fallback for:', url, 'body:', body);
        return { data: { ok: true } };
    }
  };

  api.put = async (url, body) => {
    if (url === '/api/profile') {
      const updated = setMockProfile(body);
      return {
        data: {
          full_name: updated.full_name,
          career_goal: updated.career_goal,
          hours_per_week: updated.hours_per_week,
        },
      };
    }

    console.warn('Mock API PUT fallback for:', url, 'body:', body);
    return { data: { ok: true } };
  };
}

export default api;

