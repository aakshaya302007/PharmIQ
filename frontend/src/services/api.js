const TOKEN_STORAGE_KEY = 'pharmiq_session_token';
const MODE_STORAGE_KEY = 'pharmiq_dataset_mode';
const ACTIVE_CONV_PREFIX = 'pharmiq_active_conv:';

function getSessionIdFromToken(token = '') {
  if (!token || !token.includes('.')) return '';
  return token.split('.')[0] || '';
}

export function getStoredSessionToken() {
  try {
    const persistent = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    if (persistent) return persistent;
    const legacy = window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (legacy) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, legacy);
      return legacy;
    }
    return '';
  } catch {
    return '';
  }
}

export function setStoredSessionToken(token, datasetMode = 'standard') {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    window.localStorage.setItem(MODE_STORAGE_KEY, datasetMode);
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    window.sessionStorage.setItem(MODE_STORAGE_KEY, datasetMode);
  } catch {
    // Ignore storage quota errors
  }
}

export function getStoredActiveConversation(sessionId = '') {
  const sid = sessionId || getSessionIdFromToken(getStoredSessionToken());
  if (!sid) return '';
  try {
    return window.localStorage.getItem(`${ACTIVE_CONV_PREFIX}${sid}`) || '';
  } catch {
    return '';
  }
}

export function setStoredActiveConversation(sessionId = '', conversationId = '') {
  const sid = sessionId || getSessionIdFromToken(getStoredSessionToken());
  if (!sid) return;
  try {
    if (conversationId) {
      window.localStorage.setItem(`${ACTIVE_CONV_PREFIX}${sid}`, conversationId);
    } else {
      window.localStorage.removeItem(`${ACTIVE_CONV_PREFIX}${sid}`);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function clearStoredActiveConversation(sessionId = '') {
  setStoredActiveConversation(sessionId, '');
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request(path, options = {}, retryOnAuth = true, overrideToken = null) {
  const token = overrideToken || getStoredSessionToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers['X-Session-Token'] = token;
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  if (res.status === 401 && retryOnAuth && !overrideToken && !path.includes('/api/sessions')) {
    const created = await createSession('standard');
    if (created?.session_token) {
      return request(path, options, false, null);
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) {
        message = data.detail;
      }
    } catch {
      // Ignore parse errors
    }
    throw new ApiError(message, res.status);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/csv')) {
    return res.text();
  }
  return res.json();
}

export async function createSession(datasetMode = 'standard') {
  const data = await request(
    '/api/sessions',
    {
      method: 'POST',
      body: JSON.stringify({ dataset_mode: datasetMode }),
    },
    false
  );
  setStoredSessionToken(data.session_token, data.dataset_mode);
  return data;
}

export async function createIsolatedDemoSession(datasetMode = 'official_example') {
  return request(
    '/api/sessions',
    {
      method: 'POST',
      body: JSON.stringify({ dataset_mode: datasetMode }),
    },
    false,
    ''
  );
}

export async function ensureSession() {
  const existing = getStoredSessionToken();
  if (!existing) {
    return createSession('standard');
  }
  try {
    return await request('/api/sessions/current', { method: 'GET' }, true);
  } catch (err) {
    if (err?.status === 401 || err?.status === 404) {
      return createSession('standard');
    }
    // Retry once on transient network / 5xx cold-start errors without discarding the valid session token
    await new Promise((resolve) => setTimeout(resolve, 1200));
    try {
      return await request('/api/sessions/current', { method: 'GET' }, true);
    } catch (retryErr) {
      if (retryErr?.status === 401 || retryErr?.status === 404) {
        return createSession('standard');
      }
      throw retryErr;
    }
  }
}

function toQuery(params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  });
  return qs.toString();
}

export const api = {
  getHealth: () => request('/api/health', { method: 'GET' }, false),
  getCurrentSession: () => request('/api/sessions/current', { method: 'GET' }),
  resetSession: async (datasetMode = null) => {
    const res = await request('/api/sessions/reset', {
      method: 'POST',
      body: JSON.stringify(datasetMode ? { dataset_mode: datasetMode } : {}),
    });
    clearStoredActiveConversation(res?.session_id);
    return res;
  },
  getFacilities: () => request('/api/facilities', { method: 'GET' }),
  getSuppliers: () => request('/api/suppliers', { method: 'GET' }),
  getMedicinesMaster: () => request('/api/medicines', { method: 'GET' }),
  createMedicine: (payload) =>
    request('/api/medicines', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  editMedicine: (medicineId, payload) =>
    request(`/api/medicines/${encodeURIComponent(medicineId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getDashboard: (facilityId = 'all', medicineId = 'all') =>
    request(`/api/dashboard?${toQuery({ facility_id: facilityId, medicine_id: medicineId })}`, {
      method: 'GET',
    }),
  getInventory: (params = {}) => request(`/api/inventory?${toQuery(params)}`, { method: 'GET' }),
  addBatch: (payload) =>
    request('/api/inventory/batches', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adjustStock: (payload) =>
    request('/api/inventory/adjust', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  consumeStock: (payload) =>
    request('/api/inventory/consume', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  archiveInventory: (payload) =>
    request('/api/inventory/archive', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getStockMovements: (params = {}) =>
    request(`/api/inventory/movements?${toQuery(params)}`, { method: 'GET' }),
  getStockouts: (params = {}, overrideToken = null) =>
    request(`/api/stockouts?${toQuery(params)}`, { method: 'GET' }, true, overrideToken),
  getExpiry: (params = {}, overrideToken = null) =>
    request(`/api/expiry?${toQuery(params)}`, { method: 'GET' }, true, overrideToken),
  getRedistribution: (paramsOrStatus = 'all', overrideToken = null) => {
    const queryObj =
      typeof paramsOrStatus === 'string'
        ? { status: paramsOrStatus }
        : paramsOrStatus || { status: 'all' };
    return request(
      `/api/redistribution?${toQuery(queryObj)}`,
      { method: 'GET' },
      true,
      overrideToken
    );
  },
  syncRedistribution: (horizonDays = 14) =>
    request('/api/redistribution/sync', {
      method: 'POST',
      body: JSON.stringify({ horizon_days: horizonDays }),
    }),
  actOnRedistribution: (
    proposalId,
    action,
    confirm = true,
    notes = '',
    overrideToken = null,
    controlledComplianceAck = false
  ) =>
    request(
      `/api/redistribution/${encodeURIComponent(proposalId)}/${action}`,
      {
        method: 'POST',
        body: JSON.stringify({
          confirm,
          controlled_compliance_ack: controlledComplianceAck,
          notes,
        }),
      },
      true,
      overrideToken
    ),
  getProcurement: (params = {}) =>
    request(`/api/procurement?${toQuery(params)}`, { method: 'GET' }),
  simulateProcurement: (payload) =>
    request('/api/procurement/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getAssistantInsights: (facilityId = 'all') =>
    request(`/api/assistant/insights?${toQuery({ facility_id: facilityId })}`, { method: 'GET' }),
  getAssistantConversations: () => request('/api/assistant/conversations', { method: 'GET' }),
  renameAssistantConversation: (conversationId, title) =>
    request(`/api/assistant/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    }),
  deleteAssistantConversation: (conversationId) =>
    request(`/api/assistant/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'DELETE',
    }),
  getAssistantHistory: (conversationId = 'default') =>
    request(`/api/assistant/history?${toQuery({ conversation_id: conversationId })}`, {
      method: 'GET',
    }),
  clearAssistantConversation: (conversationId = 'default') =>
    request(`/api/assistant/new?${toQuery({ conversation_id: conversationId })}`, {
      method: 'POST',
    }),
  queryAssistant: (payload, signal = undefined) =>
    request('/api/assistant/query', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    }),
  getAnalytics: (overrideToken = null) =>
    request('/api/analytics', { method: 'GET' }, true, overrideToken),
  exportAnalyticsCsv: () => request('/api/analytics/export', { method: 'GET' }),
  applyScenario: (payload) =>
    request('/api/scenarios/apply', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  resetScenario: () =>
    request('/api/scenarios/reset', {
      method: 'POST',
      body: JSON.stringify({}),
    }),
};
