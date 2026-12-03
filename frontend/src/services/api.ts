import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  timeout: 30000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('sap_monitor_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401 && window.location.pathname !== '/login') {
      localStorage.removeItem('sap_monitor_token');
      window.location.href = '/login';
    }
    return Promise.reject(err);
  }
);

export function getAuthMediaUrl(path: string, download = false): string {
  const token = localStorage.getItem('sap_monitor_token') || '';
  const sep = path.includes('?') ? '&' : '?';
  return `/api${path}${sep}token=${encodeURIComponent(token)}${download ? '&download=1' : ''}`;
}

export default api;
