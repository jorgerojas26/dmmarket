import { approvePaymentSubmission, rejectPaymentSubmission } from 'api/receivables';
import { useAuth } from 'auth/context';
import { darkSelectStyles } from 'components/selectStyles';
import { usePaymentSubmission, usePaymentSubmissions } from 'hooks/useReceivables';
import { useEffect, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Spinner from 'react-bootstrap/Spinner';
import Select from 'react-select';
import { dateLabel, money, rateLabel } from './format';
import './PaymentReview.css';

const states = [
    { value: 'pending', label: 'Pendientes' },
    { value: 'approved', label: 'Aprobados' },
    { value: 'rejected', label: 'Rechazados' },
    { value: 'all', label: 'Todos' },
];
const periods = [
    { value: 'today', label: 'Hoy' },
    { value: 'previous', label: 'Días anteriores' },
    { value: 'all', label: 'Todos los días' },
];
const stateLabels = { PENDING: 'Pendiente', APPROVED: 'Aprobado', REJECTED: 'Rechazado' };
const reasons = ['Referencia incorrecta', 'Importe incorrecto', 'Pago no localizado', 'Abono duplicado'];
const clock = (value) => String(value || '').slice(11, 16) || '—';

function CopyReference({ value }) {
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return undefined;
        const timer = setTimeout(() => setCopied(false), 2000);
        return () => clearTimeout(timer);
    }, [copied]);
    return (
        <Button
            variant="link"
            className="cxc-review-copy"
            aria-label={copied ? 'Referencia copiada' : 'Copiar referencia'}
            onClick={async () => {
                try {
                    await navigator.clipboard.writeText(value);
                    setCopied(true);
                } catch {
                    setCopied(false);
                }
            }}
        >
            {copied ? 'Copiada' : 'Copiar'}
        </Button>
    );
}

function RejectionForm({ busy, onCancel, onConfirm }) {
    const [reason, setReason] = useState('');
    const [error, setError] = useState('');
    const input = useRef(null);
    useEffect(() => {
        input.current?.focus();
    }, []);
    return (
        <Form
            className="cxc-review-rejection"
            aria-label="Motivo del rechazo"
            onSubmit={(event) => {
                event.preventDefault();
                if (!reason.trim()) {
                    setError('Indica el motivo del rechazo.');
                    return;
                }
                setError('');
                onConfirm(reason.trim());
            }}
        >
            <Form.Group controlId="cxc-rejection-reason">
                <Form.Label>
                    Motivo <span className="cxc-optional">obligatorio</span>
                </Form.Label>
                <Form.Control
                    as="textarea"
                    ref={input}
                    rows={2}
                    maxLength={250}
                    required
                    placeholder="Qué no coincide, para que el empleado pueda corregirlo"
                    value={reason}
                    isInvalid={!!error}
                    onChange={(event) => {
                        setReason(event.target.value);
                        setError('');
                    }}
                />
                <Form.Control.Feedback type="invalid">{error}</Form.Control.Feedback>
            </Form.Group>
            <fieldset className="cxc-review-reasons" aria-label="Motivos frecuentes">
                {reasons.map((option) => (
                    <Button
                        key={option}
                        type="button"
                        size="sm"
                        variant="outline-secondary"
                        onClick={() => {
                            setReason(option);
                            setError('');
                        }}
                    >
                        {option}
                    </Button>
                ))}
            </fieldset>
            <div className="cxc-actions">
                <Button variant="outline-secondary" size="sm" disabled={busy} onClick={onCancel}>
                    Cancelar
                </Button>
                <Button type="submit" variant="outline-danger" size="sm" disabled={busy}>
                    {busy ? 'Rechazando…' : 'Rechazar abono'}
                </Button>
            </div>
        </Form>
    );
}

function SubmissionDetail({ account, busy, error, onApprove, onReject, onCorrect, onBack, canReview, canCorrect }) {
    const [rejecting, setRejecting] = useState(false);
    const { submission, proposal, proposalError } = account;
    const pending = submission.state === 'PENDING';
    return (
        <section className="cxc-panel cxc-review-detail" aria-label="Detalle del abono">
            <Button variant="link" className="cxc-review-back" onClick={onBack}>
                Volver a la lista
            </Button>
            <header className="cxc-review-detail-head">
                <div>
                    <p className="cxc-review-eyebrow">
                        Abono {submission.id.slice(0, 8)}
                        <span className={`cxc-badge cxc-badge-${submission.state.toLowerCase()}`}>
                            {stateLabels[submission.state]}
                        </span>
                    </p>
                    <h3>{submission.client.name}</h3>
                    <p className="cxc-muted">
                        {submission.client.id} · {submission.methodName}
                    </p>
                </div>
                <div className="cxc-review-amount">
                    <strong>{money(submission.amount, submission.currency)}</strong>
                    {submission.currency === 'BsS' && (
                        <span>
                            {money(submission.base)} USD · tasa {rateLabel(submission.rate)}
                        </span>
                    )}
                </div>
            </header>
            {submission.corrects && (
                <p className="cxc-muted">Corrige el abono rechazado {submission.corrects.id.slice(0, 8)}.</p>
            )}
            {submission.correctedBy && (
                <p className="cxc-muted">Corregido mediante el abono {submission.correctedBy.id.slice(0, 8)}.</p>
            )}
            <dl className="cxc-review-values">
                <div>
                    <dt>Fecha del pago</dt>
                    <dd>{dateLabel(submission.paymentDate)}</dd>
                </div>
                <div>
                    <dt>Registrado</dt>
                    <dd>{clock(submission.registeredAt)}</dd>
                </div>
                <div>
                    <dt>Método</dt>
                    <dd>{submission.methodName}</dd>
                </div>
                {submission.bank && (
                    <div>
                        <dt>Banco</dt>
                        <dd>{submission.bank}</dd>
                    </div>
                )}
                <div>
                    <dt>Referencia</dt>
                    <dd>
                        {submission.reference || '—'}
                        {submission.reference && <CopyReference value={submission.reference} />}
                    </dd>
                </div>
                {submission.notes && (
                    <div className="cxc-review-wide">
                        <dt>Observaciones</dt>
                        <dd>{submission.notes}</dd>
                    </div>
                )}
            </dl>
            {proposalError && (
                <Alert variant="danger" role="alert">
                    No se puede calcular la aplicación: {proposalError}
                </Alert>
            )}
            {proposal && !proposalError && (pending || submission.state === 'APPROVED') && (
                <div className="cxc-review-proposal">
                    <h4>{pending ? 'Aplicación propuesta' : 'Aplicación registrada'}</h4>
                    {proposal.applications.length > 0 ? (
                        <ul className="cxc-review-applications" aria-label="Importes por factura">
                            {proposal.applications.map((application) => (
                                <li key={application.id}>
                                    <span>Factura {application.sale}</span>
                                    <strong>{money(application.amount)}</strong>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="cxc-muted">No hay deuda pendiente para aplicar este abono.</p>
                    )}
                    <dl className="cxc-review-totals">
                        <div>
                            <dt>Aplicado a la deuda</dt>
                            <dd>{money(proposal.applied)}</dd>
                        </div>
                        <div>
                            <dt>{pending ? 'Saldo si se aprueba' : 'Saldo al aprobar'}</dt>
                            <dd className="cxc-review-total-result">{money(proposal.balanceAfter)}</dd>
                        </div>
                    </dl>
                    {Number(proposal.excess) > 0 && (
                        <p className="cxc-muted">
                            Excedente no aplicado: {money(proposal.excess)}. No genera saldo a favor ni devolución.
                        </p>
                    )}
                </div>
            )}
            {!pending && (
                <p className="cxc-muted cxc-review-decision">
                    {submission.state === 'APPROVED'
                        ? `Aprobado el ${dateLabel(submission.decidedAt)}. La deuda del cliente ya incluye este abono.`
                        : `Rechazado el ${dateLabel(submission.decidedAt)} · ${submission.rejectionReason}`}
                </p>
            )}
            {error && (
                <Alert variant="danger" role="alert">
                    {error}
                </Alert>
            )}
            {pending && !rejecting && canReview && (
                <div className="cxc-review-actions">
                    <Button variant="outline-danger" disabled={busy} onClick={() => setRejecting(true)}>
                        Rechazar
                    </Button>
                    <Button
                        variant="primary"
                        disabled={busy || !proposal?.snapshot || !!proposalError}
                        onClick={() => onApprove(submission, proposal.snapshot)}
                    >
                        {busy ? 'Procesando…' : 'Aprobar y siguiente'}
                    </Button>
                </div>
            )}
            {pending && rejecting && canReview && (
                <RejectionForm
                    busy={busy}
                    onCancel={() => setRejecting(false)}
                    onConfirm={(reason) => onReject(submission, reason, () => setRejecting(false))}
                />
            )}
            {!pending && submission.state === 'REJECTED' && !submission.correctedBy && canReview && canCorrect && (
                <div className="cxc-review-actions">
                    <Button variant="primary" disabled={busy} onClick={() => onCorrect(submission)}>
                        Registrar corrección
                    </Button>
                </div>
            )}
        </section>
    );
}

export default function PaymentReview({ onChanged, onCorrect }) {
    const { can, runPrivileged } = useAuth();
    const canReview = can('receivables.review');
    const canCorrect = can('receivables.payment');
    const [period, setPeriod] = useState('today');
    const [state, setState] = useState('pending');
    const [term, setTerm] = useState('');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [selectedId, setSelectedId] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const list = usePaymentSubmissions({ period, state, search: term, page, limit: 30 });
    const account = usePaymentSubmission(selectedId);
    const data = list.data;
    const rows = data?.data || [];
    const summary = data?.summary;
    const total = data?.total || 0;
    const pages = Math.ceil(total / 30);
    const selected = rows.some((row) => row.id === selectedId);
    useEffect(() => {
        const items = data?.data || [];
        if (!items.length) {
            if (selectedId) setSelectedId(null);
            return;
        }
        const wide = typeof window.matchMedia !== 'function' || window.matchMedia('(min-width: 901px)').matches;
        if (wide && !items.some((row) => row.id === selectedId)) setSelectedId(items[0].id);
    }, [data, selectedId]);
    const refresh = async () => {
        setError('');
        setBusy(true);
        try {
            await Promise.allSettled([list.mutate(), account.mutate(), onChanged?.()]);
        } finally {
            setBusy(false);
        }
    };
    const approve = async (submission, snapshot) => {
        setBusy(true);
        setError('');
        try {
            await runPrivileged(() => approvePaymentSubmission(submission.id, { snapshot }));
        } catch (failure) {
            setError(failure.message);
            setBusy(false);
            await refresh();
            return;
        }
        await refresh();
    };
    const reject = async (submission, reason, done) => {
        setBusy(true);
        setError('');
        try {
            await runPrivileged(() => rejectPaymentSubmission(submission.id, { reason }));
        } catch (failure) {
            setError(failure.message);
            setBusy(false);
            await refresh();
            return;
        }
        done();
        await refresh();
    };
    const change = (setter) => (option) => {
        setter(option?.value ?? '');
        setPage(1);
        setSelectedId(null);
    };
    const option = (items, value) => items.find((item) => item.value === value);
    return (
        <div
            className="cxc-review report-tab-content"
            role="tabpanel"
            id="cxc-payments-panel"
            aria-labelledby="cxc-view-payments"
        >
            <div className="cxc-review-toolbar">
                <div className="cxc-review-search">
                    <Form
                        className="cxc-review-search-form"
                        role="search"
                        onSubmit={(event) => {
                            event.preventDefault();
                            change(setTerm)({ value: search.trim() });
                        }}
                    >
                        <Form.Control
                            className="table-search-input"
                            type="search"
                            placeholder="Buscar cliente o referencia…"
                            aria-label="Buscar abono por cliente o referencia"
                            value={search}
                            onChange={(event) => {
                                setSearch(event.target.value);
                                if (event.target.value === '') change(setTerm)('');
                            }}
                        />
                    </Form>
                </div>
                <div className="cxc-review-filters">
                    <Select
                        inputId="cxc-review-period"
                        aria-label="Período"
                        options={periods}
                        value={option(periods, period)}
                        onChange={change(setPeriod)}
                        isSearchable={false}
                        styles={darkSelectStyles}
                        classNamePrefix="search-select"
                        menuPortalTarget={document.body}
                        menuPlacement="auto"
                    />
                    <Select
                        inputId="cxc-review-state"
                        aria-label="Estado del abono"
                        options={states}
                        value={option(states, state)}
                        onChange={change(setState)}
                        isSearchable={false}
                        styles={darkSelectStyles}
                        classNamePrefix="search-select"
                        menuPortalTarget={document.body}
                        menuPlacement="auto"
                    />
                </div>
            </div>
            <p className="cxc-muted cxc-review-caption" aria-live="polite">
                {summary ? (
                    <>
                        Por verificar: <strong>{summary.pending}</strong> {summary.pending === 1 ? 'abono' : 'abonos'} ·{' '}
                        <strong>{money(summary.pendingBase)}</strong> USD
                        {summary.older > 0 && (
                            <>
                                {' · '}
                                <Button
                                    variant="link"
                                    className="cxc-review-older-link"
                                    onClick={() => change(setPeriod)({ value: 'previous' })}
                                >
                                    {summary.older} de días anteriores
                                </Button>
                            </>
                        )}
                    </>
                ) : (
                    'Cargando abonos…'
                )}
            </p>
            {list.error && (
                <Alert variant="danger" role="alert">
                    {list.error.message}
                    <Button variant="link" size="sm" onClick={() => list.mutate()}>
                        Reintentar
                    </Button>
                </Alert>
            )}
            <div className={`cxc-review-grid${selected ? ' cxc-review-grid-selected' : ''}`}>
                <div className="cxc-review-list">
                    {!data && !list.error ? (
                        <div className="cxc-loading" role="status">
                            <Spinner animation="border" size="sm" /> Cargando abonos…
                        </div>
                    ) : rows.length === 0 ? (
                        <p className="cxc-review-empty">
                            {term
                                ? 'No hay abonos para esta búsqueda.'
                                : state === 'pending'
                                  ? 'No hay abonos pendientes en este período.'
                                  : 'No hay abonos en este período.'}
                        </p>
                    ) : (
                        <div className="table-container">
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        <th>Cliente</th>
                                        <th>Importe</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map((row) => (
                                        <tr
                                            key={row.id}
                                            className={`table-row-clickable${row.id === selectedId ? ' row-selected' : ''}`}
                                            onClick={() => {
                                                setSelectedId(row.id);
                                                setError('');
                                            }}
                                        >
                                            <td>
                                                <Button
                                                    variant="link"
                                                    className="cxc-client-link"
                                                    onClick={(event) => {
                                                        event.stopPropagation();
                                                        setSelectedId(row.id);
                                                        setError('');
                                                    }}
                                                >
                                                    {row.client.name}
                                                </Button>
                                                {state === 'all' && (
                                                    <span className={`cxc-badge cxc-badge-${row.state.toLowerCase()}`}>
                                                        <span className="visually-hidden">Estado: </span>
                                                        {stateLabels[row.state]}
                                                    </span>
                                                )}
                                                <small className="cxc-muted">
                                                    {clock(row.registeredAt)} · {row.methodName}
                                                    {row.reference ? ` · Ref. ${row.reference}` : ''}
                                                </small>
                                            </td>
                                            <td>{money(row.amount, row.currency)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                    {pages > 1 && (
                        <div className="cxc-review-pages">
                            <Button
                                size="sm"
                                variant="outline-secondary"
                                disabled={page <= 1}
                                onClick={() => {
                                    setPage(page - 1);
                                    setSelectedId(null);
                                }}
                            >
                                Anterior
                            </Button>
                            <span className="cxc-muted">
                                Página {page} de {pages}
                            </span>
                            <Button
                                size="sm"
                                variant="outline-secondary"
                                disabled={page >= pages}
                                onClick={() => {
                                    setPage(page + 1);
                                    setSelectedId(null);
                                }}
                            >
                                Siguiente
                            </Button>
                        </div>
                    )}
                </div>
                {selectedId ? (
                    account.error ? (
                        <section className="cxc-panel cxc-review-detail" aria-label="Detalle del abono">
                            <Button variant="link" className="cxc-review-back" onClick={() => setSelectedId(null)}>
                                Volver a la lista
                            </Button>
                            <Alert variant="danger" role="alert">
                                {account.error.message}
                                <Button variant="link" size="sm" onClick={() => account.mutate()}>
                                    Reintentar
                                </Button>
                            </Alert>
                        </section>
                    ) : account.data ? (
                        <SubmissionDetail
                            key={account.data.submission.id}
                            account={account.data}
                            busy={busy}
                            error={error}
                            onApprove={approve}
                            onReject={reject}
                            onCorrect={onCorrect}
                            onBack={() => setSelectedId(null)}
                            canReview={canReview}
                            canCorrect={canCorrect}
                        />
                    ) : (
                        <section className="cxc-panel cxc-review-detail" aria-label="Detalle del abono">
                            <div className="cxc-loading" role="status">
                                <Spinner animation="border" size="sm" /> Cargando detalle…
                            </div>
                        </section>
                    )
                ) : (
                    <section
                        className="cxc-panel cxc-review-detail cxc-review-detail-empty"
                        aria-label="Detalle del abono"
                    >
                        <p className="cxc-muted">Selecciona un abono para revisarlo.</p>
                    </section>
                )}
            </div>
        </div>
    );
}
