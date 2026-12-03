import { configureStore } from '@reduxjs/toolkit';
import authReducer from './authSlice';
import themeReducer from './themeSlice';
import executionReducer from './executionSlice';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    theme: themeReducer,
    execution: executionReducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
