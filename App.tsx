import React, { useEffect, useState, createContext, useContext, useCallback, Suspense, lazy } from 'react';
import { Platform, View, ActivityIndicator, StyleSheet, Text, Alert } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { fetchWithAuth, refreshAuthToken } from './utils/api';
import { styles } from './styles.css';

// Lazy load feature modules for code splitting and performance
const AuthScreen = lazy(() => import('./screens/AuthScreen'));
const HomeScreen = lazy(() => import('./screens/HomeScreen'));
const RideCreationScreen = lazy(() => import('./screens/RideCreationScreen'));
const RideSearchScreen = lazy(() => import('./screens/RideSearchScreen'));
const RideDetailScreen = lazy(() => import('./screens/RideDetailScreen'));
const ChatScreen = lazy(() => import('./screens/ChatScreen'));
const ProfileScreen = lazy(() => import('./screens/ProfileScreen'));
const AdminDashboardScreen = lazy(() => import('./screens/AdminDashboardScreen'));
const PaymentScreen = lazy(() => import('./screens/PaymentScreen'));
const NotificationsScreen = lazy(() => import('./screens/NotificationsScreen'));

// Types
interface User {
  id: string;
  name: string;
  email: string;
  preferences: {
    smoking: boolean;
    music: boolean;
    petFriendly: boolean;
  };
  avatarUrl?: string;
  isAdmin: boolean;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  signIn: (credentials: { email: string; password: string }) => Promise<void>;
  signOut: () => void;
  refreshToken: () => Promise<void>;
}

// Context for global auth state
const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

const Stack = createStackNavigator();

const AuthProvider: React.FC = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Load token and user from secure storage on app start
  useEffect(() => {
    const loadAuthState = async () => {
      try {
        const storedToken = await SecureStore.getItemAsync('authToken');
        const storedUser = await AsyncStorage.getItem('userProfile');
        if (storedToken && storedUser) {
          setToken(storedToken);
          setUser(JSON.parse(storedUser));
        }
      } catch (error) {
        console.error('Failed to load auth state', error);
      } finally {
        setLoading(false);
      }
    };
    loadAuthState();
  }, []);

  // Sign in handler
  const signIn = useCallback(async (credentials: { email: string; password: string }) => {
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(credentials),
      });
      if (!response.ok) {
        throw new Error('Invalid credentials');
      }
      const data = await response.json();
      setToken(data.token);
      setUser(data.user);
      await SecureStore.setItemAsync('authToken', data.token);
      await AsyncStorage.setItem('userProfile', JSON.stringify(data.user));
    } catch (error) {
      Alert.alert('Login Failed', error.message);
      throw error;
    }
  }, []);

  // Sign out handler
  const signOut = useCallback(async () => {
    setUser(null);
    setToken(null);
    await SecureStore.deleteItemAsync('authToken');
    await AsyncStorage.removeItem('userProfile');
  }, []);

  // Refresh token handler
  const refreshToken = useCallback(async () => {
    if (!token) return;
    try {
      const newToken = await refreshAuthToken(token);
      setToken(newToken);
      await SecureStore.setItemAsync('authToken', newToken);
    } catch (error) {
      console.warn('Token refresh failed', error);
      await signOut();
    }
  }, [token, signOut]);

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#007AFF" />
      </View>
    );
  }

  return (
    <AuthContext.Provider value={{ user, token, signIn, signOut, refreshToken }}>
      {children}
    </AuthContext.Provider>
  );
};

const App: React.FC = () => {
  const { user, token, refreshToken } = useAuth();

  // Periodically refresh token to keep session alive
  useEffect(() => {
    if (!token) return;
    const interval = setInterval(() => {
      refreshToken().catch(() => {
        // Token refresh failure handled inside refreshToken
      });
    }, 15 * 60 * 1000); // every 15 minutes
    return () => clearInterval(interval);
  }, [token, refreshToken]);

  return (
    <NavigationContainer>
      <Suspense
        fallback={
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#007AFF" />
          </View>
        }
      >
        <Stack.Navigator
          screenOptions={{
            headerShown: true,
            headerStyle: { backgroundColor: '#007AFF' },
            headerTintColor: '#fff',
            headerTitleStyle: { fontWeight: 'bold' },
          }}
        >
          {!user ? (
            <Stack.Screen
              name="Auth"
              component={AuthScreen}
              options={{ title: 'Sign In / Register' }}
            />
          ) : (
            <>
              <Stack.Screen name="Home" component={HomeScreen} options={{ title: 'Carpool' }} />
              <Stack.Screen
                name="RideCreation"
                component={RideCreationScreen}
                options={{ title: 'Offer a Ride' }}
              />
              <Stack.Screen
                name="RideSearch"
                component={RideSearchScreen}
                options={{ title: 'Find a Ride' }}
              />
              <Stack.Screen
                name="RideDetail"
                component={RideDetailScreen}
                options={{ title: 'Ride Details' }}
              />
              <Stack.Screen
                name="Chat"
                component={ChatScreen}
                options={{ title: 'Chat' }}
              />
              <Stack.Screen
                name="Profile"
                component={ProfileScreen}
                options={{ title: 'Your Profile' }}
              />
              <Stack.Screen
                name="Payment"
                component={PaymentScreen}
                options={{ title: 'Payments' }}
              />
              <Stack.Screen
                name="Notifications"
                component={NotificationsScreen}
                options={{ title: 'Notifications' }}
              />
              {user.isAdmin && (
                <Stack.Screen
                  name="AdminDashboard"
                  component={AdminDashboardScreen}
                  options={{ title: 'Admin Dashboard' }}
                />
              )}
            </>
          )}
        </Stack.Navigator>
      </Suspense>
    </NavigationContainer>
  );
};

export default () => (
  <AuthProvider>
    <App />
  </AuthProvider>
);