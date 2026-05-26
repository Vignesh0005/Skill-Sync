import AsyncStorage from '@react-native-async-storage/async-storage';
import api from './api';

const USE_MOCK_AUTH =
  (process.env.EXPO_PUBLIC_USE_MOCK_AUTH ?? 'true') === 'true';

export const authService = {
  async signup(email: string, password: string, fullName?: string) {
    if (USE_MOCK_AUTH) {
      return new Promise<{ access_token: string; token_type: string; user: any }>(
        (resolve) => {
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
        }
      );
    }

    const response = await api.post('/api/auth/signup', {
      email,
      password,
      full_name: fullName,
    });
    return response.data;
  },

  async login(email: string, password: string) {
    if (USE_MOCK_AUTH) {
      return new Promise<{ access_token: string; token_type: string }>(
        (resolve) => {
          setTimeout(() => {
            resolve({
              access_token: 'mock-token',
              token_type: 'bearer',
            });
          }, 300);
        }
      );
    }

    const response = await api.post('/api/auth/login', {
      email,
      password,
    });
    return response.data;
  },

  async getCurrentUser() {
    if (USE_MOCK_AUTH) {
      const token = await AsyncStorage.getItem('token');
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

