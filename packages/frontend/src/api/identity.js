import { validIdentity } from 'branding/identity';
import { fetcher } from 'swr-config';

export async function updateIdentity(identity) {
    const saved = validIdentity(
        await fetcher('/api/identity', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(identity),
        }),
    );
    if (!saved) throw new Error('No se pudo verificar la identidad del sistema.');
    return saved;
}
