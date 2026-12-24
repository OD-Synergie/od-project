import { api } from './axios';

export async function fetchCsrfToken() {
  const { data } = await api.get('/csrf-token');

  return data.token;
}
