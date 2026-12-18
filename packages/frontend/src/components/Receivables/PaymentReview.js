import { approvePaymentSubmission, rejectPaymentSubmission } from 'api/receivables';
import { useAuth } from 'auth/context';
import { modalManager } from 'components/Modal';
import { usePaymentSubmission, usePaymentSubmissions } from 'hooks/useReceivables';
import { useEffect, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Offcanvas from 'react-bootstrap/Offcanvas';
import Spinner from 'react-bootstrap/Spinner';
import { ConciliationModal } from './Conciliation';
import { dateLabel, dateTimeLabel, money } from './format';
import './PaymentReview.css';

const stateLabels = { PENDING: 'Pendiente', APPROVED: 'Aprobado', REJECTED: 'Rechazado' };
const reasons = ['Referencia incorrecta', 'Importe incorrecto', 'Pago no localizado', 'Abono duplicado'];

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

function RejectionModal({ busy, error, onCancel, onConfirm }) {
    const [reason, setReason] = useState('');
    const [invalid, setInvalid] = useState(false);
    const input = useRef(null);
    useEffect(() => {
        input.current?.focus();
    }, []);
    return (
        <Modal show onHide={busy ? undefined : onCancel} centered className="cxc-rejection-modal">
            <Modal.Header closeButton={!busy} closeLabel="Cerrar rechazo">
                <Modal.Title>Rechazar abono</Modal.Title>
            </Modal.Header>
            <Form
                onSubmit={(event) => {
                    event.preventDefault();
                    if (!reason.trim()) {
                        setInvalid(true);
                        return;
                    }
                    setInvalid(false);
                    onConfirm(reason.trim());
                }}
            >
                <Modal.Body>
                    <Form.Group controlId="cxc-rejection-reason">
                        <Form.Label>
                            Motivo <span className="cxc-optional">obligatorio</span>
                        </Form.Label>
                        <Form.Control
                            as="textarea"
                            ref={input}
                            rows={3}
                            maxLength={250}
                            required
                            placeholder="Ej. la referencia no aparece en el estado de cuenta"
                            value={reason}
                            isInvalid={invalid}
                            onChange={(event) => {
                                setReason(event.target.value);
                                setInvalid(false);
                            }}
                        />
                        <Form.Control.Feedback type="invalid">Indica el motivo del rechazo.</Form.Control.Feedback>
                    </Form.Group>
                    <fieldset className="cxc-review-reasons" aria-label="Motivos frecuentes">
                        {reasons.map((option) => (
                            <Button
                                key={option}
                                type="button"
                                size="sm"
                                variant="outline-secondary"
                                disabled={busy}
                                onClick={() => {
                                    setReason(option);
                                    setInvalid(false);
                                }}
                            >
                                {option}
                            </Button>
                        ))}
                    </fieldset>
                    {error && (
                        <Alert variant="danger" role="alert" className="mb-0 mt-3">
                            {error}
                        </Alert>
                    )}
                </Modal.Body>
                <Modal.Footer>
                    <Button variant="outline-secondary" disabled={busy} onClick={onCancel}>
                        Cancelar
                    </Button>
                    <Button type="submit" variant="outline-danger" disabled={busy}>
                        {busy ? 'Rechazando…' : 'Rechazar abono'}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}

function SubmissionDetail({
    account,
    busy,
    error,
    onApprove,
    onReject,
    onCorrect,
    onViewBacking,
    canReview,
    canCorrect,
}) {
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
                    <p className="cxc-review-client-id">{submission.client.id}</p>
                </div>
                <div className="cxc-review-amount">
                    <strong>{money(submission.amount, submission.currency)}</strong>
                    {submission.currency === 'BsS' && <span>{money(submission.base)} USD</span>}
                </div>
            </header>
            {submission.backing && (
                <button
                    type="button"
                    className="cxc-review-backing"
                    onClick={() => onViewBacking?.(submission.backing.runId)}
                    title={`Ver conciliación #${submission.backing.runId}`}
                >
                    <span className="cxc-review-backing-icon" aria-hidden="true">
                        <svg
                            width="18"
                            height="18"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <title>Respaldo bancario</title>
                            <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3Z" />
                            <path d="m9 12 2 2 4-4" />
                        </svg>
                    </span>
                    <span className="cxc-review-backing-info">
                        <strong>Respaldado por conciliación #{submission.backing.runId}</strong>
                        <span>
                            {[
                                submission.backing.bank,
                                submission.backing.date && dateLabel(submission.backing.date),
                                submission.backing.reference && `Ref. ${submission.backing.reference}`,
                            ]
                                .filter(Boolean)
                                .join(' · ')}
                        </span>
                    </span>
                    <span className="cxc-review-backing-action" aria-hidden="true">
                        Ver conciliación →
                    </span>
                </button>
            )}
            <dl className="cxc-review-values">
                <div>
                    <dt>Fecha del pago</dt>
                    <dd>{dateLabel(submission.paymentDate)}</dd>
                </div>
                <div>
                    <dt>Registrado</dt>
                    <dd>{dateTimeLabel(submission.registeredAt)}</dd>
                </div>
                <div>
                    <dt>Método</dt>
                    <dd>{submission.methodName}</dd>
                </div>
                <div>
                    <dt>Referencia</dt>
                    <dd>
                        {submission.reference || '—'}
                        {submission.reference && <CopyReference value={submission.reference} />}
                    </dd>
                </div>
                {submission.bank && (
                    <div>
                        <dt>Banco</dt>
                        <dd>{submission.bank}</dd>
                    </div>
                )}
                {submission.notes && (
                    <div className="cxc-review-wide">
                        <dt>Observaciones</dt>
                        <dd>{submission.notes}</dd>
                    </div>
                )}
            </dl>
            {submission.corrects && (
                <p className="cxc-review-facts">Corrige el abono rechazado {submission.corrects.id.slice(0, 8)}.</p>
            )}
            {submission.correctedBy && (
                <p className="cxc-review-facts">Corregido mediante el abono {submission.correctedBy.id.slice(0, 8)}.</p>
            )}
            {proposalError && (
                <Alert variant="danger" role="alert">
                    No se puede calcular la aplicación: {proposalError}
                </Alert>
            )}
            {proposal && !proposalError && (pending || submission.state === 'APPROVED') && (
                <p className="cxc-review-balance">
                    <span>{pending ? 'Saldo si se aprueba' : 'Saldo al aprobar'}</span>
                    <span className="cxc-review-balance-values">
                        <strong className="cxc-review-balance-before">
                            {money(Number(proposal.balanceAfter) + Number(proposal.applied))}
                        </strong>
                        <span aria-hidden="true">→</span>
                        <strong className="cxc-review-balance-after">{money(proposal.balanceAfter)}</strong>
                    </span>
                </p>
            )}
            {!pending && (
                <p className="cxc-review-facts">
                    {submission.state === 'APPROVED'
                        ? `Aprobado el ${dateLabel(submission.decidedAt)}`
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
                <RejectionModal
                    busy={busy}
                    error={error}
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

export default function PaymentReview({ from, to, state, onChanged, onCorrect, refreshToken }) {
    const { can, runPrivileged } = useAuth();
    const canReview = can('receivables.review');
    const canCorrect = can('receivables.payment');
    const [term, setTerm] = useState('');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [selectedId, setSelectedId] = useState(null);
    const [conciliationRun, setConciliationRun] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const list = usePaymentSubmissions({ from, to, state, search: term, page, limit: 30 });
    const reload = useRef(null);
    reload.current = list.mutate;
    useEffect(() => {
        if (refreshToken) reload.current?.();
    }, [refreshToken]);
    const account = usePaymentSubmission(selectedId);
    const data = list.data;
    const rows = data?.data || [];
    const total = data?.total || 0;
    const pages = Math.ceil(total / 30);
    useEffect(() => {
        setPage(1);
        setSelectedId(null);
    }, [from, to, state]);
    useEffect(() => {
        const next = search.trim();
        if (next === term) return undefined;
        const timer = setTimeout(() => {
            setTerm(next);
            setPage(1);
            setSelectedId(null);
        }, 350);
        return () => clearTimeout(timer);
    }, [search, term]);
    const refresh = async () => {
        setError('');
        setBusy(true);
        try {
            await Promise.allSettled([list.mutate(), account.mutate(), onChanged?.()]);
        } finally {
            setBusy(false);
        }
    };
    const refreshFromConciliation = () => Promise.allSettled([list.mutate(), account.mutate(), onChanged?.()]);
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
        setSelectedId(null);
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
        setSelectedId(null);
        await refresh();
    };
    return (
        <div className="cxc-review" role="tabpanel" id="cxc-payments-panel" aria-labelledby="cxc-view-payments">
            <div className="table-toolbar cxc-review-toolbar">
                <div className="table-search-bar">
                    <svg
                        className="table-search-icon"
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                    >
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                        />
                    </svg>
                    <input
                        className="table-search-input"
                        type="search"
                        placeholder="Buscar por cliente o referencia…"
                        aria-label="Buscar abono por cliente o referencia"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                    />
                </div>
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
                                <th>Estado</th>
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
                                    <td className="cxc-review-when">{dateTimeLabel(row.registeredAt)}</td>
                                    <td>{row.reference || '—'}</td>
                                    <td>
                                        <span className={`cxc-badge cxc-badge-${row.state.toLowerCase()}`}>
                                            {stateLabels[row.state]}
                                        </span>
                                        {row.backing && (
                                            <span
                                                className="cxc-badge cxc-badge-backed"
                                                title={`Respaldado por conciliación #${row.backing.runId}`}
                                            >
                                                Respaldado
                                            </span>
                                        )}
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
                    manager={modalManager}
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
                                onViewBacking={(runId) => setConciliationRun(runId)}
                                onApprove={approve}
                                onReject={reject}
                                onCorrect={onCorrect}
                                canReview={canReview}
                                canCorrect={canCorrect}
                            />
                        ) : (
                            <div className="cxc-loading" role="status">
                                <Spinner animation="border" size="sm" /> Cargando detalle…
                            </div>
                        )}
                    </Offcanvas.Body>
                </Offcanvas>
            )}
            {conciliationRun != null && (
                <ConciliationModal
                    initialRun={conciliationRun}
                    onChanged={refreshFromConciliation}
                    onClose={() => setConciliationRun(null)}
                />
            )}
        </div>
    );
}
