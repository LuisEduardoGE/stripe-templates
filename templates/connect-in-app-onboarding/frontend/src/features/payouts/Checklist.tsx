import { AlertCircle, ArrowRight, CircleCheck, Clock, Hourglass } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "../../components/ui/alert";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../components/ui/card";
import { STEP_TITLES } from "./format";
import { PayoutsLink } from "./navigation";
import type { Me, StepStatus } from "./types";

const BADGES: Record<
  StepStatus,
  {
    label: string;
    variant: "success" | "default" | "warning" | "secondary" | "destructive";
    icon: ReactNode;
  }
> = {
  done: {
    label: "Done",
    variant: "success",
    icon: <CircleCheck aria-hidden />,
  },
  todo: {
    label: "To do",
    variant: "default",
    icon: <ArrowRight aria-hidden />,
  },
  review: {
    label: "Being reviewed",
    variant: "warning",
    icon: <Hourglass aria-hidden />,
  },
  later: { label: "Later", variant: "secondary", icon: <Clock aria-hidden /> },
  problem: {
    label: "Problem",
    variant: "destructive",
    icon: <AlertCircle aria-hidden />,
  },
};

interface ChecklistProps {
  me: Me;
  /** Where sellers write when Stripe asks for something this app cannot collect. */
  supportEmail?: string;
}

/** The setup steps with their state. Documents and extra info only appear when Stripe asks for them. */
export function Checklist({ me, supportEmail = "support@example.com" }: ChecklistProps) {
  return (
    <div className="flex max-w-xl flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Set up payouts</CardTitle>
          <CardDescription>Finish these steps so Stripe can pay you.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {me.steps.map((step) => {
              const badge = BADGES[step.state];
              const title = STEP_TITLES[step.id];
              const actionable = step.state === "todo" || step.state === "problem";
              const laterNames = step.id === "extra" && step.state === "later" ? me.later.map((f) => f.label) : [];
              return (
                <li key={step.id} aria-label={title} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium">{title}</span>
                    <div className="flex items-center gap-2">
                      <Badge variant={badge.variant}>
                        {badge.icon}
                        {badge.label}
                      </Badge>
                      {actionable && (
                        <Button asChild size="sm" variant={step.state === "problem" ? "outline" : "default"}>
                          <PayoutsLink to={`/payouts/step/${step.id}`}>
                            {step.state === "problem" ? "Fix" : "Start"}
                            <span className="sr-only"> {title}</span>
                          </PayoutsLink>
                        </Button>
                      )}
                    </div>
                  </div>
                  {laterNames.length > 0 && (
                    <p className="text-sm text-muted-foreground">Stripe may ask later for: {laterNames.join(", ")}</p>
                  )}
                  {step.errors.map((message) => (
                    <p key={message} className="text-sm text-destructive">
                      {message}
                    </p>
                  ))}
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>
      {me.unknown.length > 0 && (
        <Alert>
          <AlertCircle aria-hidden />
          <AlertTitle>We need to check one more thing with you</AlertTitle>
          <AlertDescription>
            <p>
              Stripe asked for something we cannot collect here. Write to{" "}
              <a href={`mailto:${supportEmail}`} className="text-primary underline-offset-4 hover:underline">
                {supportEmail}
              </a>{" "}
              and we will sort it out with you.
            </p>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
