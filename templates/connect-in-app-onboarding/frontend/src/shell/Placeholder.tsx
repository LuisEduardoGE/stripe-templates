import { Construction } from "lucide-react";
import { Card, CardDescription, CardHeader, CardTitle } from "../components/ui/card";

/** Stand-in for a screen that is not built yet. */
export function Placeholder({ title }: { title: string }) {
  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Construction className="size-5 text-muted-foreground" aria-hidden />
          {title}
        </CardTitle>
        <CardDescription>This screen is coming next.</CardDescription>
      </CardHeader>
    </Card>
  );
}
