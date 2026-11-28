import { AlertCircle, ArrowRight, CircleCheck, Clock } from "lucide-react";
import { useEffect, useState } from "react";
import { PayoutsLink } from "./navigation";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../../components/ui/card";
import type { Api } from "./api";
import { formatEur, STEP_TITLES } from "./format";
import type { Me, PayoutsOverview } from "./types";

interface HomeSummaryProps {
  api: Pick<Api, "me" | "payouts">;
}

/** Home: one card with the shop name, the setup status and its next step, and the balance once active. */
export function HomeSummary({ api }: HomeSummaryProps) {
  const [me, setMe] = useState<Me | null>(null);
  const [balance, setBalance] = useState<PayoutsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .me()
      .then(async (m) => {
        if (!live) return;
        setMe(m);
        if (m.ready) {
          const overview = await api.payouts();
          if (live) setBalance(overview);
        }
      })
      .catch((e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : "Could not load your account");
      });
    return () => {
      live = false;
    };
  }, [api]);

  if (error) {
    return (
      <Alert variant="destructive" className="max-w-xl">
        <AlertCircle aria-hidden />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (!me) return <p className="text-sm text-muted-foreground">Loading…</p>;

  const next = me.steps.find((s) => s.state === "todo" || s.state === "problem");

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardDescription>Your shop</CardDescription>
        <CardTitle className="text-2xl">{me.seller.display_name}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {me.ready ? (
          <>
            <Badge variant="success">
              <CircleCheck aria-hidden /> Ready to get paid
            </Badge>
            <div>
              <p className="text-sm text-muted-foreground">Available balance</p>
              <p className="text-3xl font-semibold tabular-nums">{balance ? formatEur(balance.available) : "…"}</p>
              {balance && balance.pending > 0 && (
                <p className="text-sm text-muted-foreground">
                  <span className="tabular-nums">{formatEur(balance.pending)}</span> on its way
                </p>
              )}
            </div>
          </>
        ) : next ? (
          <p className="text-sm">
            {next.state === "problem" ? "Stripe needs a fix before you can get paid." : "Finish setting up to get paid."}
          </p>
        ) : (
          <p className="flex items-center gap-2 text-sm">
            <Clock className="size-4 text-muted-foreground" aria-hidden />
            {me.unknown.length > 0
              ? "We need to check one more thing with you. Open Payouts for details."
              : "Stripe is reviewing your details. This usually takes a few minutes."}
          </p>
        )}
      </CardContent>
      <CardFooter>
        {me.ready ? (
          <Button asChild variant="outline">
            <PayoutsLink to="/payouts">View payouts</PayoutsLink>
          </Button>
        ) : next ? (
          <Button asChild>
            <PayoutsLink to={`/payouts/step/${next.id}`}>
              Continue: {STEP_TITLES[next.id]} <ArrowRight aria-hidden />
            </PayoutsLink>
          </Button>
        ) : (
          <Button asChild variant="outline">
            <PayoutsLink to="/payouts">See setup status</PayoutsLink>
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
