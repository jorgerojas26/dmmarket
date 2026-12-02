import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CurrencyRateContext } from 'context/currency_rate';
import { useClientRoutes } from 'hooks/useClients';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import VentasPage from './index';

jest.mock('auth/context', () => ({ useAuth: () => ({ has: () => true, can: () => true }) }));
jest.mock('hooks/useClients', () => ({ useClientRoutes: jest.fn() }));
jest.mock('components/Sidebar', () => () => null);
jest.mock('./DesgloseView', () => () => null);
jest.mock('./DespachoView', () => () => null);

const GLOBAL = {
    kpis: { totalRawProfit: 4928747.59, totalInvoices: 29184, avgTicket: 168.89, totalQuantity: 433663.058 },
    bestEmployee: { id: '2', name: 'Vendedor global', totalSales: 2628507.27 },
    topProducts: [],
    topClients: [],
    groupSalesChart: [{ categoria: 'Grupo sintético', rawProfit: 4928747.59 }],
    routeSalesChart: [{ id: '"ATG"', name: 'ALTAGRACIA (DEPOSITO)', sales: 503913.27 }],
};
const ROUTE_ATG = {
    kpis: { totalRawProfit: 503913.27, totalInvoices: 1209, avgTicket: 416.8, totalQuantity: 83973.956 },
    bestEmployee: { id: '1', name: 'Vendedor de la ruta', totalSales: 503913.27 },
    topProducts: [],
    topClients: [],
    groupSalesChart: [{ categoria: 'Grupo sintético', rawProfit: 503913.27 }],
    routeSalesChart: [{ id: '"ATG"', name: 'ALTAGRACIA (DEPOSITO)', sales: 503913.27 }],
};

const requests = [];

beforeEach(() => {
    requests.length = 0;
    useClientRoutes.mockReturnValue({
        data: [{ Id_Ruta: 'ATG', Nombre: 'ALTAGRACIA (DEPOSITO)' }],
        isLoading: false,
    });
    global.fetch = jest.fn(async (url) => {
        const parsed = new URL(url, 'http://localhost');
        requests.push(parsed);
        const body =
            parsed.pathname === '/api/dashboard/sales'
                ? parsed.searchParams.get('ruta')
                    ? ROUTE_ATG
                    : GLOBAL
                : { products: [], newProducts: [], summary: null };
        return { ok: true, json: async () => body };
    });
});

const grossSales = () => screen.getByText('Venta Bruta').closest('.dashboard-kpi-card');

const salesRequests = () => requests.filter((url) => url.pathname === '/api/dashboard/sales');

const renderPage = (view = 'dashboard') =>
    render(
        <SWRConfig value={{ provider: () => new Map(), revalidateOnFocus: false, dedupingInterval: 0 }}>
            <CurrencyRateContext.Provider value={{ currencyRate: { Cambio: 1 }, setCurrencyRate: jest.fn() }}>
                <MemoryRouter initialEntries={[`/ventas?view=${view}&from=2026-01-01&to=2026-08-08`]}>
                    <VentasPage />
                </MemoryRouter>
            </CurrencyRateContext.Provider>
        </SWRConfig>,
    );

it('sin ruta pide los datos globales y con ruta pide solo los de esa ruta', async () => {
    const { container } = renderPage();
    await waitFor(() => expect(grossSales()).toHaveTextContent('$4.928.747,59'));
    expect(salesRequests()[0].searchParams.has('ruta')).toBe(false);
    expect(screen.getByText('Vendedor global')).toBeInTheDocument();

    const header = screen.getByRole('heading', { name: 'Dashboard de Ventas' }).closest('.report-page-header');
    expect(header).toContainElement(screen.getByLabelText('Ruta'));
    expect(header).toContainElement(container.querySelector('.date-range-trigger'));

    userEvent.click(screen.getByLabelText('Ruta'));
    userEvent.click(screen.getByText('ALTAGRACIA (DEPOSITO) (ATG)'));

    await waitFor(() => expect(grossSales()).toHaveTextContent('$503.913,27'));
    expect(screen.getByText('Vendedor de la ruta')).toBeInTheDocument();
    const filtered = salesRequests().at(-1);
    expect(filtered.searchParams.get('ruta')).toBe('ATG');
    expect(filtered.searchParams.get('from')).toBe('2026-01-01');
    await waitFor(() =>
        expect(
            requests.some((url) => url.pathname === '/api/dashboard/pareto' && url.searchParams.get('ruta') === 'ATG'),
        ).toBe(true),
    );

    userEvent.click(container.querySelector('.search-select__clear-indicator'));
    await waitFor(() => expect(salesRequests().at(-1).searchParams.has('ruta')).toBe(false));
    await waitFor(() => expect(grossSales()).toHaveTextContent('$4.928.747,59'));
    expect(screen.getByText('Vendedor global')).toBeInTheDocument();
});

it('no ofrece el filtro de ruta fuera del dashboard', () => {
    renderPage('despacho');
    expect(screen.queryByLabelText('Ruta')).not.toBeInTheDocument();
});
