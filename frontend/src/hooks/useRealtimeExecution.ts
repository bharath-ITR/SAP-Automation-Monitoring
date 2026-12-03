import { useEffect } from 'react';
import { useDispatch } from 'react-redux';
import { setLiveState, appendLog } from '../store/executionSlice';

export function useRealtimeExecution(onTransactionComplete?: () => void) {
  const dispatch = useDispatch();

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      ws = new WebSocket(wsUrl);
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'state') {
            dispatch(setLiveState(msg.payload));
          } else if (msg.type === 'log') {
            dispatch(appendLog(msg.payload));
          } else if (msg.type === 'transaction_complete' && onTransactionComplete) {
            onTransactionComplete();
          }
        } catch {
          // ignore malformed messages
        }
      };
      ws.onclose = () => {
        reconnectTimer = window.setTimeout(connect, 3000);
      };
    };

    connect();
    return () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [dispatch, onTransactionComplete]);
}
