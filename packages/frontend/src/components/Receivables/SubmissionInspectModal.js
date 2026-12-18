import Modal from 'components/Modal';
import { usePaymentSubmission } from 'hooks/useReceivables';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Spinner from 'react-bootstrap/Spinner';
import { dateLabel, dateTimeLabel, money } from './format';
import './PaymentReview.css';

const stateLabels = { PENDING: 'Pendiente', APPROVED: 'Aprobado', REJECTED: 'Rechazado' };

export default function SubmissionInspectModal({ id, onClose }) {
    const { data, error, mutate } = usePaymentSubmission(id);
    const submission = data?.submission || null;
    return (
        <Modal show={Boolean(id)} onHide={onClose} centered className="cxc-inspect-modal">
            <Modal.Header closeButton closeLabel="Cerrar abono registrado">
                <Modal.Title>Abono registrado</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {error ? (
                    <Alert variant="danger" role="alert">
                        {error.message}
                        <Button variant="link" size="sm" onClick={() => mutate()}>
                            Reintentar
                        </Button>
                    </Alert>
                ) : !submission ? (
                    <div className="cxc-loading" role="status">
                        <Spinner animation="border" size="sm" /> Cargando abono…
                    </div>
                ) : (
                    <>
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
                                <dd>{submission.reference || '—'}</dd>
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
                        {submission.state === 'REJECTED' && submission.rejectionReason && (
                            <p className="cxc-review-facts">
                                Rechazado el {dateLabel(submission.decidedAt)} · {submission.rejectionReason}
                            </p>
                        )}
                        {submission.state === 'APPROVED' && (
                            <p className="cxc-review-facts">Aprobado el {dateLabel(submission.decidedAt)}</p>
                        )}
                    </>
                )}
            </Modal.Body>
            <Modal.Footer>
                <Button variant="outline-secondary" onClick={onClose}>
                    Cerrar
                </Button>
            </Modal.Footer>
        </Modal>
    );
}
