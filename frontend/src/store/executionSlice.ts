import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { LiveExecutionState } from '../types';

const initialState: LiveExecutionState = {
  isRunning: false,
  executionId: null,
  executionCode: null,
  systemId: null,
  status: 'Idle',
  currentTcode: '',
  completedCount: 0,
  totalCount: 0,
  progressPercent: 0,
  logs: [],
  errors: [],
};

const executionSlice = createSlice({
  name: 'execution',
  initialState,
  reducers: {
    setLiveState(_state, action: PayloadAction<LiveExecutionState>) {
      return action.payload;
    },
    appendLog(state, action: PayloadAction<{ tcode: string; level: string; message: string; timestamp: string }>) {
      state.logs = [...state.logs.slice(-199), action.payload];
      if (action.payload.level === 'error') {
        state.errors = [...state.errors.slice(-49), action.payload];
      }
    },
  },
});

export const { setLiveState, appendLog } = executionSlice.actions;
export default executionSlice.reducer;
