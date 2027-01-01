import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { explain, sessionKey, useSession } from "../account";
import { Button } from "../ui/button";
import { date } from "./shared";

/** What the owner of the site tells everyone, or warns this user about. */
export function Notices() {
  const client = useQueryClient();
  const { announcement, warnings = [] } = useSession().data ?? {};
  const confirm = useMutation({
    mutationFn: (id: string) => api.confirmWarning(id),
    onSuccess: () => client.invalidateQueries({ queryKey: sessionKey }),
  });
  return (
    <>
      {warnings.map(({ id, message, at }) => (
        <section
          key={id}
          className="site-notice"
          data-warning
          aria-label="Warning"
        >
          <div>
            <strong>Warning from the owner of this site</strong>
            <p>{message}</p>
            <small>{date.format(new Date(at))}</small>
            {confirm.error && confirm.variables === id && (
              <p role="alert">{explain(confirm.error)}</p>
            )}
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={confirm.isPending}
            onClick={() => confirm.mutate(id)}
          >
            I understand
          </Button>
        </section>
      ))}
      {announcement && (
        <section className="site-notice" aria-label="Announcement">
          <p>{announcement}</p>
        </section>
      )}
    </>
  );
}
