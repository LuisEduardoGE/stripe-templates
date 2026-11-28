import { AlertCircle, CircleCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { Badge } from "../../components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import type { Api } from "./api";
import { Checklist } from "./Checklist";
import { Earnings } from "./Earnings";
import { useMe } from "./useMe";

interface PayoutsPageProps {
  api: Pick<Api, "me" | "payouts" | "testPayment" | "instantPayout">;
  supportEmail?: string;
  /** Rendered under the earnings, once ready: room for the host app's own payout content. */
  children?: ReactNode;
}

/**
 * The checklist until Stripe says the account is ready, then the ready banner and the earnings
 * (balance, transfers, payout history, Pay out now). Polls while Stripe reviews.
 */
export function PayoutsPage({ api, supportEmail, children }: PayoutsPageProps) {
  const { me, error } = useMe(api, { poll: true });

  if (error && !me) {
    return (
      <Alert variant="destructive" className="max-w-xl">
        <AlertCircle aria-hidden />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (!me) return <p className="text-sm text-muted-foreground">Loading…</p>;

  if (!me.ready) return <Checklist me={me} supportEmail={supportEmail} />;

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>{me.seller.display_name}</CardTitle>
        </CardHeader>
        <CardContent>
          <Badge variant="success">
            <CircleCheck aria-hidden /> Ready to get paid
          </Badge>
        </CardContent>
      </Card>
      <Earnings api={api} testMode={me.test_mode} />
      {children}
    </div>
  );
}
