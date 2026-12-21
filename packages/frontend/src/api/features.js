import { fetcher } from 'swr-config';

export const fetchFeatures = () => fetcher('/api/features');
