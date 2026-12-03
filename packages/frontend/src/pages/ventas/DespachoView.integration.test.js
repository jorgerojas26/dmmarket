import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CurrencyRateProvider } from 'context/currency_rate';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import DespachoView from './DespachoView';

jest.mock('auth/context', () => ({ useAuth: () => ({ has: () => true, can: () => true }) }));

const invoice = (id) => ({
    invoiceId: String(id).padStart(10, '0'),
    client: `Cliente ${id}`,
    rif: `J-${id}`,
    createdAt: '2026-10-25',
    products: [],
    total: 0,
    utilidad: 0,
});

it('selecciona todas las facturas aunque el total de la tabla haya quedado desactualizado', async () => {
    const originalFetch = global.fetch;
    let invoices = Array.from({ length: 68 }, (_, index) => invoice(68 - index));
    const requests = [];
    global.fetch = jest.fn(async (url) => {
        const { pathname, searchParams } = new URL(url, 'http://localhost');
        if (!['/api/invoices', '/api/invoices/selection'].includes(pathname)) {
            return { ok: true, json: async () => [{ Id_Ruta: 'VP', Nombre: 'Valle de la pascua' }] };
        }
        requests.push({ pathname, searchParams });
        const page = Number(searchParams.get('page') || 1);
        const limit = Number(searchParams.get('limit') || 20);
        return {
            ok: true,
            json: async () => ({
                data:
                    pathname === '/api/invoices/selection'
                        ? invoices
                        : invoices.slice((page - 1) * limit, page * limit),
                pagination: { page, limit, total: invoices.length },
                totals: { total: 0, utilidad: 0 },
            }),
        };
    });

    try {
        const { container } = render(
            <MemoryRouter>
                <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, revalidateOnFocus: false }}>
                    <CurrencyRateProvider>
                        <DespachoView dateRange={{ from: '2026-10-25', to: '2026-10-25' }} showNoe={false} isActive />
                    </CurrencyRateProvider>
                </SWRConfig>
            </MemoryRouter>,
        );
        userEvent.click(screen.getByLabelText('Ruta'));
        userEvent.click(await screen.findByText('Valle de la pascua (VP)'));
        await waitFor(() => expect(requests.some(({ searchParams }) => searchParams.get('ruta') === 'VP')).toBe(true));
        await screen.findByText('Mostrando 1–50 de 68 resultados');
        expect(
            within(container.querySelector('table'))
                .getAllByRole('columnheader')
                .map((header) => header.textContent.trim()),
        ).toEqual(['', 'Factura', 'Fecha', 'Cliente', 'RIF', 'TOTAL', 'UTILIDAD']);
        expect(requests[0].searchParams.get('sortBy')).toBe('invoiceId');
        expect(requests[0].searchParams.get('sortDir')).toBe('desc');
        userEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
        await screen.findByText('Cliente 1');
        invoices = [invoice(70), invoice(69), ...invoices];
        const table = container.querySelector('table');
        fireEvent.click(within(table).getAllByRole('checkbox')[0]);
        await screen.findByRole('button', { name: 'Ver selección (70)' });
        await screen.findByText('Mostrando 51–70 de 70 resultados');
        await waitFor(() => {
            const checkboxes = within(table).getAllByRole('checkbox');
            expect(checkboxes.length).toBe(21);
            checkboxes.forEach((checkbox) => {
                expect(checkbox).toBeChecked();
            });
        });
        expect(
            requests.some(
                ({ pathname, searchParams }) =>
                    pathname === '/api/invoices/selection' &&
                    searchParams.get('ruta') === 'VP' &&
                    !searchParams.has('all'),
            ),
        ).toBe(true);
        fireEvent.click(within(table).getAllByRole('checkbox')[0]);
        await waitFor(() => expect(screen.queryByRole('button', { name: /Ver selección/ })).not.toBeInTheDocument());
    } finally {
        global.fetch = originalFetch;
    }
});
