import { annulExpense } from 'api/expenses';
import { useAuth } from 'auth/context';
import Modal from 'components/Modal';
import { useEffect, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Spinner from 'react-bootstrap/Spinner';
import { formatCurrency } from 'utils/format';

export default function VoidExpenseModal({ expense, onCancel, onAnnulled }) {
    const { runPrivileged } = useAuth();
    const [motivo, setMotivo] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const reasonInput = useRef(null);
    const errorElement = useRef(null);

    useEffect(() => {
        reasonInput.current?.focus();
    }, []);

    useEffect(() => {
        if (error) errorElement.current?.focus();
    }, [error]);

    const submit = async (event) => {
        event?.preventDefault();
        if (busy) return;
        const trimmed = motivo.trim();
        if (!trimmed) {
            setError('Indica el motivo de la anulación.');
            return;
        }
        setBusy(true);
        setError('');
        try {
            const updated = await runPrivileged(() => annulExpense(expense.id, trimmed));
            onAnnulled(updated);
        } catch (failure) {
            if (failure.name !== 'AbortError') setError(failure.message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal
            show
            onHide={busy ? undefined : onCancel}
            centered
            className="exp-modal"
            aria-labelledby="exp-void-title"
        >
            <Modal.Header closeButton={!busy} closeLabel="Cerrar anulación">
                <Modal.Title id="exp-void-title">Anular gasto</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                <p className="exp-modal-text">
                    El gasto de {formatCurrency(expense.montoUsd)} dejará de contar en la utilidad. Se conserva el
                    registro con su motivo.
                </p>
                <Form onSubmit={submit}>
                    <Form.Group controlId="exp-void-reason">
                        <Form.Label>Motivo</Form.Label>
                        <Form.Control
                            as="textarea"
                            rows={2}
                            maxLength={255}
                            ref={reasonInput}
                            value={motivo}
                            placeholder="Ej.: Se cargó dos veces"
                            onChange={(event) => {
                                setMotivo(event.target.value);
                                setError('');
                            }}
                        />
                    </Form.Group>
                </Form>
                {error && (
                    <Alert variant="danger" role="alert" tabIndex={-1} ref={errorElement} className="mb-0 mt-3">
                        {error}
                    </Alert>
                )}
            </Modal.Body>
            <Modal.Footer>
                <Button variant="outline-secondary" disabled={busy} onClick={onCancel}>
                    Cancelar
                </Button>
                <Button variant="danger" disabled={busy} onClick={submit}>
                    {busy ? <Spinner animation="border" size="sm" aria-hidden="true" /> : 'Anular gasto'}
                </Button>
            </Modal.Footer>
        </Modal>
    );
}
