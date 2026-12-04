import { currentIdentity, subscribeIdentity, accentHex } from 'branding/identity';
import { createContext, useContext, useEffect, useState } from 'react';

const IdentityContext = createContext({ identity: currentIdentity() });

export function IdentityProvider({ children }) {
    const [identity, setIdentity] = useState(currentIdentity);
    useEffect(() => subscribeIdentity(setIdentity), []);
    return <IdentityContext.Provider value={{ identity }}>{children}</IdentityContext.Provider>;
}

export const useIdentity = () => useContext(IdentityContext);

export const useAccentHex = () => accentHex(useIdentity().identity.accent);
