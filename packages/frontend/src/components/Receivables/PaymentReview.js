import { approvePaymentSubmission, rejectPaymentSubmission } from 'api/receivables';
import { useAuth } from 'auth/context';
import { usePaymentSubmission, usePaymentSubmissions } from 'hooks/useReceivables';
import { useEffect, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Spinner from 'react-bootstrap/Spinner';
import { dateLabel, money, rateLabel } from './format';
import './PaymentReview.css';

const states = [
    ['pending', 'Pendientes'],
    ['approved', 'Aprobados'],
    ['rejected', 'Rechazados'],
    ['all', 'Todos'],
];
const periods = [
    ['today', 'Hoy'],
    ['previous', 'Días anteriores'],
    ['all', 'Todos los días'],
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
            size="sm"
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
                <Form.Label>Motivo del rechazo</Form.Label>
                <Form.Control
                    as="textarea"
                    ref={input}
                    rows={2}
                    maxLength={250}
                    required
                    placeholder="Explica qué no coincide para que el empleado pueda corregirlo"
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
                    {busy ? 'Rechazando…' : 'Confirmar rechazo'}
                </Button>
            </div>
        </Form>
    );
}

function SubmissionDetail({ account, busy, error, onApprove, onReject, onCorrect, canReview, canCorrect }) {
    const [rejecting, setRejecting] = useState(false);
    const { submission, proposal, proposalError } = account;
    const pending = submission.state === 'PENDING';
    return (
        <section className="cxc-review-detail" aria-label="Detalle del abono">
            <header className="cxc-review-detail-head">
                <div>
                    <h4>{submission.client.name}</h4>
                    <p>
                        Abono {submission.id.slice(0, 8)} ·{' '}
                        <span className={`cxc-review-state cxc-review-state-${submission.state.toLowerCase()}`}>
                            {stateLabels[submission.state]}
                        </span>
                    </p>
                </div>
                <div className="cxc-review-amount">
                    <strong>{money(submission.amount, submission.currency)}</strong>
                    {submission.currency === 'BsS' && (
                        <span>
                            = {money(submission.base)} USD · tasa {rateLabel(submission.rate)}
                        </span>
                    )}
                </div>
            </header>
            {submission.corrects && (
                <Alert variant="info" className="cxc-review-note">
                    Corrige el abono rechazado {submission.corrects.id.slice(0, 8)}.
                </Alert>
            )}
            {submission.correctedBy && (
                <Alert variant="info" className="cxc-review-note">
                    Corregido mediante el abono {submission.correctedBy.id.slice(0, 8)}.
                </Alert>
            )}
            <dl className="cxc-review-data">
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
                <Alert variant="warning" role="alert">
                    No se puede calcular la aplicación del abono: {proposalError}
                </Alert>
            )}
            {proposal && (
                <div className="cxc-review-proposal">
                    <h5>Aplicación propuesta</h5>
                    <ul className="cxc-review-applications" aria-label="Importes por factura">
                        {proposal.applications.map((application) => (
                            <li key={application.id}>
                                <span>Factura {application.sale}</span>
                                <strong>{money(application.amount)}</strong>
                            </li>
                        ))}
                    </ul>
                    {proposal.applications.length === 0 && (
                        <p className="cxc-muted">No hay deuda pendiente para aplicar este abono.</p>
                    )}
                    <dl className="cxc-review-totals">
                        <div>
                            <dt>Aplicado a la deuda</dt>
                            <dd>{money(proposal.applied)}</dd>
                        </div>
                        {Number(proposal.excess) > 0 && (
                            <div>
                                <dt>Excedente no aplicado</dt>
                                <dd>{money(proposal.excess)}</dd>
                            </div>
                        )}
                        <div>
                            <dt>Saldo después de aprobar</dt>
                            <dd>{money(proposal.balanceAfter)}</dd>
                        </div>
                    </dl>
                    {Number(proposal.excess) > 0 && (
                        <p className="cxc-muted">
                            El excedente no genera saldo a favor ni devolución; quedará informado en el abono.
                        </p>
                    )}
                </div>
            )}
            {submission.state === 'REJECTED' && (
                <div className="cxc-review-decision" role="status">
                    <p>
                        <strong>Rechazado</strong> el {dateLabel(submission.decidedAt)}.
                    </p>
                    <p>Motivo: {submission.rejectionReason}</p>
                </div>
            )}
            {submission.state === 'APPROVED' && (
                <div className="cxc-review-decision" role="status">
                    <p>
                        <strong>Aprobado</strong> el {dateLabel(submission.decidedAt)}. La deuda del cliente ya incluye
                        este abono.
                    </p>
                </div>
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
    const change = (setter) => (value) => {
        setter(value);
        setPage(1);
        setSelectedId(null);
    };
    return (
        <div className="cxc-review" role="tabpanel" id="cxc-payments-panel" aria-labelledby="cxc-view-payments">
            <header className="cxc-review-header">
                <div className="cxc-review-summary" role="status">
                    <strong>
                        {summary ? summary.pending : '—'}{' '}
                        {summary?.pending === 1 ? 'abono pendiente' : 'abonos pendientes'}
                    </strong>
                    <span>
                        {summary ? money(summary.pendingBase) : '—'} USD por verificar
                        {summary?.approvedToday > 0 && ` · ${summary.approvedToday} aprobados hoy`}
                        {summary?.rejectedToday > 0 && ` · ${summary.rejectedToday} rechazados hoy`}
                    </span>
                </div>
                <Form
                    className="cxc-review-search"
                    role="search"
                    onSubmit={(event) => {
                        event.preventDefault();
                        change(setTerm)(search.trim());
                    }}
                >
                    <Form.Control
                        type="search"
                        placeholder="Buscar cliente o referencia"
                        aria-label="Buscar abono por cliente o referencia"
                        value={search}
                        onChange={(event) => {
                            setSearch(event.target.value);
                            if (event.target.value === '') change(setTerm)('');
                        }}
                    />
                    <Button type="submit" variant="outline-secondary">
                        Buscar
                    </Button>
                </Form>
                <div className="cxc-review-filters">
                    <fieldset className="cxc-review-toggle" aria-label="Período">
                        {periods.map(([value, label]) => (
                            <Button
                                key={value}
                                variant="link"
                                aria-pressed={period === value}
                                onClick={() => change(setPeriod)(value)}
                            >
                                {label}
                            </Button>
                        ))}
                    </fieldset>
                    <Form.Select
                        aria-label="Estado del abono"
                        value={state}
                        onChange={(event) => change(setState)(event.target.value)}
                    >
                        {states.map(([value, label]) => (
                            <option key={value} value={value}>
                                {label}
                            </option>
                        ))}
                    </Form.Select>
                </div>
            </header>
            {period === 'today' && summary?.older > 0 && (
                <Alert variant="info" className="cxc-review-older">
                    <span>
                        Hay {summary.older} {summary.older === 1 ? 'abono pendiente' : 'abonos pendientes'} de días
                        anteriores.
                    </span>
                    <Button variant="link" size="sm" onClick={() => change(setPeriod)('previous')}>
                        Ver anteriores
                    </Button>
                </Alert>
            )}
            {list.error && (
                <Alert variant="danger" role="alert">
                    {list.error.message}
                    <Button variant="link" size="sm" onClick={() => list.mutate()}>
                        Reintentar
                    </Button>
                </Alert>
            )}
            <div className={`cxc-review-grid${selectedId ? ' cxc-review-grid-selected' : ''}`}>
                <section className="cxc-review-list-panel" aria-label="Abonos">
                    {!data && !list.error && (
                        <div className="cxc-loading" role="status">
                            <Spinner animation="border" size="sm" /> Cargando abonos…
                        </div>
                    )}
                    {data && rows.length === 0 && (
                        <div className="cxc-review-empty">
                            <h4>
                                {term
                                    ? 'Sin resultados'
                                    : state === 'pending'
                                      ? 'No hay abonos pendientes'
                                      : 'No hay abonos en este período'}
                            </h4>
                            <p>
                                {term
                                    ? 'Prueba con otro cliente o referencia.'
                                    : state === 'pending'
                                      ? 'Los abonos que registren los empleados aparecerán aquí para su verificación.'
                                      : 'Cambia el período o el estado para ver otros abonos.'}
                            </p>
                        </div>
                    )}
                    {rows.length > 0 && (
                        <ul className="cxc-review-list">
                            {rows.map((row) => (
                                <li key={row.id}>
                                    <button
                                        type="button"
                                        className={`cxc-review-row${row.id === selectedId ? ' cxc-review-row-active' : ''}`}
                                        aria-current={row.id === selectedId ? 'true' : undefined}
                                        onClick={() => {
                                            setSelectedId(row.id);
                                            setError('');
                                        }}
                                    >
                                        <span className="cxc-review-row-main">
                                            <strong>{row.client.name}</strong>
                                            <span className="cxc-review-row-amount">
                                                {money(row.amount, row.currency)}
                                            </span>
                                        </span>
                                        <span className="cxc-review-row-meta">
                                            {clock(row.registeredAt)}
                                            {row.reference ? ` · Ref. ${row.reference}` : ''} · {row.methodName}
                                        </span>
                                        {state === 'all' && (
                                            <span
                                                className={`cxc-review-state cxc-review-state-${row.state.toLowerCase()}`}
                                            >
                                                {stateLabels[row.state]}
                                            </span>
                                        )}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    {pages > 1 && (
                        <nav className="cxc-review-pages" aria-label="Páginas de abonos">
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
                            <span>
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
                        </nav>
                    )}
                </section>
                {selectedId ? (
                    account.error ? (
                        <section className="cxc-review-detail" aria-label="Detalle del abono">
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
                        <>
                            <Button variant="link" className="cxc-review-back" onClick={() => setSelectedId(null)}>
                                Volver a la lista
                            </Button>
                            <SubmissionDetail
                                key={account.data.submission.id}
                                account={account.data}
                                busy={busy}
                                error={error}
                                onApprove={approve}
                                onReject={reject}
                                onCorrect={onCorrect}
                                canReview={canReview}
                                canCorrect={canCorrect}
                            />
                        </>
                    ) : (
                        <section className="cxc-review-detail" aria-label="Detalle del abono">
                            <div className="cxc-loading" role="status">
                                <Spinner animation="border" size="sm" /> Cargando detalle…
                            </div>
                        </section>
                    )
                ) : (
                    <section className="cxc-review-detail cxc-review-detail-empty" aria-label="Detalle del abono">
                        <p>Selecciona un abono para revisar sus datos y decidir.</p>
                    </section>
                )}
            </div>
        </div>
    );
}
