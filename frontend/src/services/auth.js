import api from './api';

const USE_MOCK_AUTH =
  (import.meta.env.VITE_USE_MOCK_AUTH ?? 'true') === 'true';

export const authService = {
  async signup(email, password, fullName) {
    if (USE_MOCK_AUTH) {
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve({
            access_token: 'mock-token',
            token_type: 'bearer',
            user: {
              id: 1,
              email,
              full_name: fullName || 'Demo User',
            },
          });
        }, 300);
      });
    }

    const response = await api.post('/api/auth/signup', {
      email,
      password,
      full_name: fullName,
    });
    return response.data; // Returns { access_token, token_type, user }
  },

  async login(email, password) {
    if (USE_MOCK_AUTH) {
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve({
            access_token: 'mock-token',
            token_type: 'bearer',
          });
        }, 300);
      });
    }

    const response = await api.post(
      '/api/auth/login',
      new URLSearchParams({
        username: email,
        password: password,
      }),
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      }
    );
    return response.data;
  },

  async getCurrentUser() {
    if (USE_MOCK_AUTH) {
      const token = localStorage.getItem('token');
      if (!token) {
        throw new Error('Not authenticated');
      }
      return {
        id: 1,
        email: 'demo@example.com',
        full_name: 'Demo User',
      };
    }

    const response = await api.get('/api/auth/me');
    return response.data;
  },
};

