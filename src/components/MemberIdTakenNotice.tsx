// Shown in Add client when the member ID typed in already belongs to a
// client: asks whether that is the same person, then opens their details or,
// for a closed case, starts a new authorization (ReopenCaseDialog). Documents
// uploaded in Add client are filed on that client when the answer is yes.
import React, { useState } from 'react';
import { format } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ReopenCaseDialog } from '@/components/ReopenCaseDialog';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import type { MemberIdMatch } from '@/lib/intakeCalls';

export const MemberIdTakenNotice: React.FC<{
  memberId: string;
  /** Null when the client who has it is not one this person can see. */
  match: MemberIdMatch | null;
  /** Closes the Add client window. */
  onDone: () => void;
  /** "No": the member ID was typed wrong. */
  onChangeMemberId: () => void;
  /** "Yes": file what was uploaded on the existing client before opening them. */
  onSamePerson?: (clientId: string, clientName: string) => Promise<void>;
}> = ({ memberId, match, onDone, onChangeMemberId, onSamePerson }) => {
  const navigate = useNavigate();
  const { isAdmin } = useIsAdmin();
  const [reopening, setReopening] = useState(false);
  const [filing, setFiling] = useState(false);

  const open = async (id: string) => {
    if (onSamePerson && match) {
      setFiling(true);
      try {
        await onSamePerson(id, match.name);
      } finally {
        setFiling(false);
      }
    }
    onDone();
    navigate('/', { state: { view: 'clients', clientId: id } });
  };
  const closedOn = match?.closedDate ? format(new Date(`${match.closedDate}T12:00:00`), 'MM/dd/yyyy') : null;

  return (
    <div role="alert" className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
        Member ID {memberId.trim()} is already in use
      </p>
      {!match ? (
        <p>Another client already has this member ID. Ask an admin to find that client.</p>
      ) : match.deleted ? (
        <p>
          <span className="font-semibold">{match.name}</span> has this member ID and was deleted. Recover them from Recently deleted on the
          Billing page.
        </p>
      ) : (
        <>
          <p>
            <span className="font-semibold">{match.name}</span> has this member ID.
            {match.closed && ` Their case was closed${closedOn ? ` on ${closedOn}` : ''}.`} Is this the same person?
          </p>
          <div className="flex flex-wrap gap-2">
            {match.closed ? (
              isAdmin ? (
                <Button size="sm" disabled={filing} onClick={() => setReopening(true)}>
                  Yes, start a new authorization
                </Button>
              ) : (
                <Button size="sm" disabled={filing} onClick={() => void open(match.id)}>
                  Yes, open {match.name}
                </Button>
              )
            ) : (
              <Button size="sm" disabled={filing} onClick={() => void open(match.id)}>
                Yes, open {match.name}
              </Button>
            )}
            <Button size="sm" variant="outline" className="bg-white" onClick={onChangeMemberId}>
              No, change the member ID
            </Button>
          </div>
          {match.closed && !isAdmin && <p>Ask an admin to start a new authorization.</p>}
        </>
      )}
      {reopening && match && (
        <ReopenCaseDialog
          open
          onOpenChange={(o) => !o && setReopening(false)}
          clientId={match.id}
          clientName={match.name}
          newAuthorization
          onReopened={() => {
            setReopening(false);
            void open(match.id);
          }}
        />
      )}
    </div>
  );
};
