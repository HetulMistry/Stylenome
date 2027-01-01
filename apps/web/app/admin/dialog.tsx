import { useMutation, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { explain } from "../account";
import { Button } from "../ui/button";
import { adminKey } from "./api";

/** Runs one action at a time, then reads the panel again. */
export function useAction() {
  const client = useQueryClient();
  const action = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; done: string }) =>
      run(),
    onSettled: () => client.invalidateQueries({ queryKey: adminKey }),
  });
  return {
    pending: action.isPending,
    act: (
      run: () => Promise<unknown>,
      done: string,
      onSuccess: () => void = () => {},
    ) => action.mutate({ run, done }, { onSuccess }),
    outcome: (
      <>
        <p role="status">{action.isSuccess && action.variables.done}</p>
        <p role="alert" className="text-danger">
          {action.error && explain(action.error)}
        </p>
      </>
    ),
  };
}

export function ManageDialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      className="scan-dialog session-dialog admin-manage"
      ref={dialog}
      aria-labelledby="manage-title"
      onClose={onClose}
    >
      <div className="dashboard-heading">
        <h2 id="manage-title">{title}</h2>
        <Button
          size="sm"
          variant="ghost"
          aria-label="Close"
          onClick={() => dialog.current?.close()}
        >
          <X aria-hidden />
        </Button>
      </div>
      {children}
    </dialog>
  );
}
