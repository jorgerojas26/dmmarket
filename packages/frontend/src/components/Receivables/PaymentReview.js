import { approvePaymentSubmission, rejectPaymentSubmission } from 'api/receivables';
import { usePaymentSubmission, usePaymentSubmissions } from 'hooks/useReceivables';
import { useEffect, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Offcanvas from 'react-bootstrap/Offcanvas';
import Spinner from 'react-bootstrap/Spinner';
import { dateLabel, money, rateLabel } from './format';
import './PaymentReview.css';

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

function SubmissionDetail({ account, busy, error, onApprove, onReject, onCorrect }) {
    const [rejecting, setRejecting] = useState(false);
    const { submission, proposal, proposalError } = account;
    const pending = submission.state === 'PENDING';
    return (
        <section className="cxc-review-detail" aria-label="Detalle del abono">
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
                <div>
                    <dt>Banco</dt>
                    <dd>{submission.bank || '—'}</dd>
                </div>
                <div>
                    <dt>Referencia</dt>
                    <dd>
                        {submission.reference || '—'}
                        {submission.reference && <CopyReference value={submission.reference} />}
                    </dd>
                </div>
                <div>
                    <dt>Observaciones</dt>
                    <dd>{submission.notes || '—'}</dd>
                </div>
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
            {pending && !rejecting && (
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
            {pending && rejecting && (
                <RejectionForm
                    busy={busy}
                    onCancel={() => setRejecting(false)}
                    onConfirm={(reason) => onReject(submission, reason, () => setRejecting(false))}
                />
            )}
            {!pending && submission.state === 'REJECTED' && !submission.correctedBy && (
                <div className="cxc-review-actions">
                    <Button variant="primary" disabled={busy} onClick={() => onCorrect(submission)}>
                        Registrar corrección
                    </Button>
                </div>
            )}
        </section>
    );
}

export default function PaymentReview({ from, to, state, onChanged, onCorrect }) {
    const [term, setTerm] = useState('');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [selectedId, setSelectedId] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const list = usePaymentSubmissions({ from, to, state, search: term, page, limit: 30 });
    const account = usePaymentSubmission(selectedId);
    const data = list.data;
    const rows = data?.data || [];
    const total = data?.total || 0;
    const pages = Math.ceil(total / 30);
    useEffect(() => {
        setPage(1);
        setSelectedId(null);
    }, [from, to, state]);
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
            await approvePaymentSubmission(submission.id, { snapshot });
        } catch (failure) {
            setError(failure.message);
            setBusy(false);
            await refresh();
            return;
        }
        setSelectedId(null);
        await refresh();
    };
    const reject = async (submission, reason, done) => {
        setBusy(true);
        setError('');
        try {
            await rejectPaymentSubmission(submission.id, { reason });
        } catch (failure) {
            setError(failure.message);
            setBusy(false);
            await refresh();
            return;
        }
        done();
        setSelectedId(null);
        await refresh();
    };
    return (
        <div className="cxc-review" role="tabpanel" id="cxc-payments-panel" aria-labelledby="cxc-view-payments">
            <div className="cxc-review-toolbar">
                <Form
                    className="cxc-review-search"
                    role="search"
                    onSubmit={(event) => {
                        event.preventDefault();
                        setTerm(search.trim());
                        setPage(1);
                        setSelectedId(null);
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
                            if (event.target.value === '') {
                                setTerm('');
                                setPage(1);
                                setSelectedId(null);
                            }
                        }}
                    />
                </Form>
            </div>
            {list.error && (
                <Alert variant="danger" role="alert">
                    {list.error.message}
                    <Button variant="link" size="sm" onClick={() => list.mutate()}>
                        Reintentar
                    </Button>
                </Alert>
            )}
            {!data && !list.error ? (
                <div className="cxc-loading" role="status">
                    <Spinner animation="border" size="sm" /> Cargando abonos…
                </div>
            ) : rows.length === 0 ? (
                <p className="cxc-review-empty">
                    {term
                        ? 'No hay abonos para esta búsqueda.'
                        : state === 'pending'
                          ? 'No hay abonos pendientes con estos filtros.'
                          : 'No hay abonos con estos filtros.'}
                </p>
            ) : (
                <div className="table-container cxc-review-list">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Cliente</th>
                                <th>Importe</th>
                                <th>Registrado</th>
                                <th>Referencia</th>
                                <th>Situación</th>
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
                                    </td>
                                    <td>{money(row.amount, row.currency)}</td>
                                    <td>{clock(row.registeredAt)}</td>
                                    <td>{row.reference || '—'}</td>
                                    <td>
                                        <span className={`cxc-badge cxc-badge-${row.state.toLowerCase()}`}>
                                            {stateLabels[row.state]}
                                        </span>
                                    </td>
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
            {selectedId && (
                <Offcanvas
                    show
                    placement="end"
                    onHide={() => setSelectedId(null)}
                    className="cxc-review-drawer"
                    aria-labelledby="cxc-review-title"
                >
                    <Offcanvas.Header closeButton closeLabel="Cerrar revisión">
                        <Offcanvas.Title id="cxc-review-title">Revisar abono</Offcanvas.Title>
                    </Offcanvas.Header>
                    <Offcanvas.Body>
                        {account.error ? (
                            <Alert variant="danger" role="alert">
                                {account.error.message}
                                <Button variant="link" size="sm" onClick={() => account.mutate()}>
                                    Reintentar
                                </Button>
                            </Alert>
                        ) : account.data ? (
                            <SubmissionDetail
                                key={account.data.submission.id}
                                account={account.data}
                                busy={busy}
                                error={error}
                                onApprove={approve}
                                onReject={reject}
                                onCorrect={onCorrect}
                            />
                        ) : (
                            <div className="cxc-loading" role="status">
                                <Spinner animation="border" size="sm" /> Cargando detalle…
                            </div>
                        )}
                    </Offcanvas.Body>
                </Offcanvas>
            )}
        </div>
    );
}
