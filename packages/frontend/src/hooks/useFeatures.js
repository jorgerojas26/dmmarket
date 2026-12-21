import { fetchFeatures } from 'api/features';
import { useAuth } from 'auth/context';
import useSWR from 'hooks/swr-wrapper';

export default function useFeatures() {
    const { session } = useAuth();
    const ready = session?.stage === 'ready';
    const { data } = useSWR(ready ? 'features' : null, fetchFeatures, { revalidateOnFocus: false });
    return { expenses: data?.expenses === true };
}
