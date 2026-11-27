import { createContext, useContext } from "react";

/** Lets a fork lane or the session card switch which session is read as the main line */
export const LineCtx = createContext<{ follow: (sessionId: string) => void }>({ follow: () => {} });
export const useLines = () => useContext(LineCtx);
