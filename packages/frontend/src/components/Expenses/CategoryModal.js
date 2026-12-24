import { createExpenseCategory, updateExpenseCategory } from 'api/expenses';
import { useAuth } from 'auth/context';
import Modal from 'components/Modal';
import { useEffect, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Spinner from 'react-bootstrap/Spinner';

const BEHAVIOR_HELP = {
    fijo: 'Se paga igual cada mes, aunque vendas más o menos (alquiler, sueldos).',
    variable: 'Cambia con el nivel de ventas o actividad (comisiones, combustible, fletes).',
    mixto: 'Tiene una parte fija y otra que varía (electricidad, mantenimiento).',
};

export default function CategoryModal({ category, catalog, onClose, onSaved }) {
    const { runPrivileged } = useAuth();
    const editing = Boolean(category?.id);
    const [nombre, setNombre] = useState(category?.nombre || '');
    const [grupo, setGrupo] = useState(category?.grupo || catalog.grupos[0]?.key || '');
    const [comportamiento, setComportamiento] = useState(category?.comportamiento || 'fijo');
    const [activa, setActiva] = useState(category ? category.activa : true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const nameInput = useRef(null);
    const errorElement = useRef(null);

    useEffect(() => {
        nameInput.current?.focus();
    }, []);

    useEffect(() => {
        if (error) errorElement.current?.focus();
    }, [error]);

    const submit = async (event) => {
        event?.preventDefault();
        if (busy) return;
        const trimmed = nombre.trim();
        if (!trimmed) {
            setError('Indica el nombre de la categoría.');
            return;
        }
        setBusy(true);
        setError('');
        try {
            const body = { nombre: trimmed, grupo, comportamiento, ...(editing ? { activa } : {}) };
            const saved = await runPrivileged(() =>
                editing ? updateExpenseCategory(category.id, body) : createExpenseCategory(body),
            );
            onSaved(saved);
        } catch (failure) {
            if (failure.name !== 'AbortError') setError(failure.message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal
            show
            onHide={busy ? undefined : onClose}
            centered
            className="exp-modal"
            aria-labelledby="exp-category-title"
        >
            <Modal.Header closeButton={!busy} closeLabel="Cerrar categoría">
                <Modal.Title id="exp-category-title">{editing ? 'Editar categoría' : 'Nueva categoría'}</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                <Form onSubmit={submit} className="exp-form">
                    <Form.Group controlId="exp-category-name">
                        <Form.Label>Nombre</Form.Label>
                        <Form.Control
                            ref={nameInput}
                            maxLength={80}
                            value={nombre}
                            placeholder="Ej.: Mantenimiento de vehículos"
                            onChange={(event) => {
                                setNombre(event.target.value);
                                setError('');
                            }}
                        />
                    </Form.Group>
                    <Form.Group controlId="exp-category-group">
                        <Form.Label>Grupo</Form.Label>
                        <Form.Select value={grupo} onChange={(event) => setGrupo(event.target.value)}>
                            {catalog.grupos.map((option) => (
                                <option key={option.key} value={option.key}>
                                    {option.nombre}
                                </option>
                            ))}
                        </Form.Select>
                    </Form.Group>
                    <fieldset className="exp-behavior-set">
                        <legend className="form-label">Comportamiento</legend>
                        {catalog.comportamientos.map((option) => (
                            <div className="exp-behavior-option" key={option.key}>
                                <Form.Check
                                    type="radio"
                                    id={`exp-behavior-${option.key}`}
                                    name="exp-behavior"
                                    label={option.nombre}
                                    checked={comportamiento === option.key}
                                    onChange={() => setComportamiento(option.key)}
                                />
                                <span className="exp-hint">{BEHAVIOR_HELP[option.key]}</span>
                            </div>
                        ))}
                    </fieldset>
                    {editing && (
                        <>
                            <Form.Check
                                type="switch"
                                id="exp-category-active"
                                label="Activa"
                                checked={activa}
                                onChange={(event) => setActiva(event.target.checked)}
                            />
                            <p className="exp-hint mb-0">
                                Las categorías inactivas no se ofrecen al registrar, pero se conservan en los reportes.
                                Cambiar el comportamiento recalcula los reportes históricos.
                            </p>
                        </>
                    )}
                </Form>
                {error && (
                    <Alert variant="danger" role="alert" tabIndex={-1} ref={errorElement} className="mb-0 mt-3">
                        {error}
                    </Alert>
                )}
            </Modal.Body>
            <Modal.Footer>
                <Button variant="outline-secondary" disabled={busy} onClick={onClose}>
                    Cancelar
                </Button>
                <Button variant="primary" disabled={busy} onClick={submit}>
                    {busy ? <Spinner animation="border" size="sm" aria-hidden="true" /> : 'Guardar'}
                </Button>
            </Modal.Footer>
        </Modal>
    );
}
