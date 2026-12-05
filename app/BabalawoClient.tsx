"use client";

// Client mount for the Babalawo app shell. The app reads the tracking
// route from the URL hash at first render, so it is mounted only in the
// browser (no server prerender), exactly as the original build ran it.

import { useState } from "react";
import dynamic from "next/dynamic";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const App = dynamic(
  () => import("../client/src/App").then((m) => m.App),
  { ssr: false },
);

export default function BabalawoClient() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, refetchOnWindowFocus: false },
        },
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  );
}
