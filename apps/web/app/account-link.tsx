import { AccountButton } from "./account";
import { Providers } from "./providers";

/** The account button as an island of its own, for pages that are mostly static. */
export function AccountLink() {
  return (
    <Providers>
      <AccountButton />
    </Providers>
  );
}
