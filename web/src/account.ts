import { createContext, useContext } from "react";
import type { Account } from "./api.ts";

const AccountContext = createContext<Account>({ name: "", role: "read" });
export const AccountProvider = AccountContext.Provider;

/** Who is logged in. */
export const useAccount = () => useContext(AccountContext);
/** Whether to offer changes. The API decides on its own, this only hides what it would refuse. */
export const useCanWrite = () => useAccount().role === "write";
