import { useAuth } from 'auth/context';
import { ResourceBoundary } from 'auth/resources';
import AccessDenied from 'components/AccessDenied';
import Sidebar from 'components/Sidebar';
import { DateTime } from 'luxon';
import { DocumentPreferenceGate } from 'pages/configuracion/PreferencesRecovery';
import { useEffect, useState } from 'react';
import Container from 'react-bootstrap/Container';
import { useHistory, useLocation } from 'react-router-dom';
import CategoriesView from './CategoriesView';
import ExpensesView from './ExpensesView';
import RecurringView from './RecurringView';
import SummaryView from './SummaryView';

const VIEWS = {
    utilidad: {
        key: 'utilidad',
        label: 'Utilidad',
        resource: 'expenses.summary',
        capability: 'expenses.summary.read',
    },
    gastos: {
        key: 'gastos',
        label: 'Gastos',
        resource: 'expenses.list',
        capability: 'expenses.list.read',
    },
    recurrentes: {
        key: 'recurrentes',
        label: 'Recurrentes',
        resource: 'expenses.recurring',
        capability: 'expenses.recurring.read',
    },
    categorias: {
        key: 'categorias',
        label: 'Categorías',
        resource: 'expenses.categories',
        capability: 'expenses.categories.read',
    },
};

const ORDER = ['utilidad', 'gastos', 'recurrentes', 'categorias'];

const icon = (children) => (
    <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
    >
        {children}
    </svg>
);

const ICONS = {
    utilidad: icon(
        <>
            <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
            <polyline points="16 7 22 7 22 13" />
        </>,
    ),
    gastos: icon(
        <>
            <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
            <path d="M8 7h8M8 11h8M8 15h5" />
        </>,
    ),
    recurrentes: icon(
        <>
            <polyline points="17 1 21 5 17 9" />
            <path d="M3 11V9a4 4 0 0 1 4-4h14" />
            <polyline points="7 23 3 19 7 15" />
            <path d="M21 13v2a4 4 0 0 1-4 4H3" />
        </>,
    ),
    categorias: icon(
        <>
            <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.83z" />
            <line x1="7" y1="7" x2="7.01" y2="7" />
        </>,
    ),
};

const defaultRange = () => ({
    from: DateTime.now().startOf('month').toISODate(),
    to: DateTime.now().toISODate(),
});

const isoOr = (value, fallback) => (/^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value : fallback);

const GastosPage = ({ onLogout, logoutError }) => {
    const { has } = useAuth();
    const available = ORDER.filter((key) => has(VIEWS[key].capability));
    const history = useHistory();
    const location = useLocation();
    const searchParams = new URLSearchParams(location.search);
    const urlView = searchParams.get('view');
    const [view, setView] = useState(urlView && available.includes(urlView) ? urlView : available[0]);
    const [range, setRange] = useState(() => {
        const fallback = defaultRange();
        return {
            from: isoOr(searchParams.get('from'), fallback.from),
            to: isoOr(searchParams.get('to'), fallback.to),
        };
    });

    useEffect(() => {
        if (!VIEWS[view] || !available.includes(view)) return;
        const params = new URLSearchParams(window.location.search);
        params.set('view', view);
        params.set('from', range.from);
        params.set('to', range.to);
        history.replace({ search: params.toString() });
    }, [view, range, history]);

    const sidebarItems = available.map((key) => ({
        eventKey: key,
        label: VIEWS[key].label,
        icon: ICONS[key],
    }));

    const changeView = (next) => {
        if (!next || next === view) return;
        if (available.includes(next)) setView(next);
    };

    if (!available.length || !available.includes(view)) return <AccessDenied />;

    return (
        <ResourceBoundary resource={VIEWS[view].resource}>
            <Container as="section" aria-label="Gastos" fluid className="clientes-layout p-0">
                <div className="clientes-row">
                    <Sidebar activeKey={view} onSelect={changeView} items={sidebarItems} />
                    <div className="clientes-content p-4">
                        <DocumentPreferenceGate onLeave={onLogout} logoutError={logoutError}>
                            {view === 'utilidad' && <SummaryView range={range} onRangeChange={setRange} />}
                            {view === 'gastos' && <ExpensesView range={range} onRangeChange={setRange} />}
                            {view === 'recurrentes' && <RecurringView />}
                            {view === 'categorias' && <CategoriesView />}
                        </DocumentPreferenceGate>
                    </div>
                </div>
            </Container>
        </ResourceBoundary>
    );
};

export default GastosPage;
