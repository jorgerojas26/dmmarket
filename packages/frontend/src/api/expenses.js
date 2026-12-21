const BASE = '/api/expenses';

async function request(path, options) {
    const response = await fetch(`${BASE}${path}`, options);
    const body = await response.json().catch(() => null);
    if (!response.ok) {
        const error = new Error(body?.error?.message || 'No se pudo comunicar con gastos. Vuelve a intentar.');
        error.status = response.status;
        error.code = body?.error?.code;
        throw error;
    }
    if (!body) throw new Error('La respuesta de gastos no es válida.');
    return body;
}

const params = (filters) => {
    const query = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
    });
    return query.toString();
};

const json = (method, body) => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
});

export const fetchExpenseSummary = (filters) => request(`/summary?${params(filters)}`);
export const fetchExpenses = (filters) => request(`?${params(filters)}`);
export const fetchExpense = (id) => request(`/${encodeURIComponent(id)}`);
export const createExpense = (body) => request('', json('POST', body));
export const updateExpense = (id, body) => request(`/${encodeURIComponent(id)}`, json('PUT', body));
export const annulExpense = (id, motivo) => request(`/${encodeURIComponent(id)}/annul`, json('POST', { motivo }));
export const fetchExpenseCategories = () => request('/categories');
export const createExpenseCategory = (body) => request('/categories', json('POST', body));
export const updateExpenseCategory = (id, body) => request(`/categories/${encodeURIComponent(id)}`, json('PUT', body));
export const fetchExpenseVendors = () => request('/vendors');
export const createExpenseVendor = (nombre) => request('/vendors', json('POST', { nombre }));
export const fetchExpenseRecurrences = () => request('/recurrences');
export const createExpenseRecurrence = (body) => request('/recurrences', json('POST', body));
export const updateExpenseRecurrence = (id, body) =>
    request(`/recurrences/${encodeURIComponent(id)}`, json('PUT', body));
export const fetchExpenseChecklist = (mes) => request(`/checklist?${params({ mes })}`);
