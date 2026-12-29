import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error?.message || "Eroare neașteptată în interfață." };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[60dvh] flex-col items-center justify-center p-6 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#DC4545]/12 text-[#DC4545] mb-4">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-semibold">A apărut o eroare de afișare</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">{this.state.errorMessage}</p>
          <Button
            className="mt-5"
            variant="accent"
            onClick={() => {
              this.setState({ hasError: false, errorMessage: "" });
              window.location.reload();
            }}
          >
            <RotateCcw className="h-4 w-4" />
            Reîncarcă aplicația
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}
