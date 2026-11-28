import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { appRoutes } from "./App";
import { createApi } from "./features/payouts";
import "./index.css";

// One API client for the app's lifetime. A lost session (a 401 from any call) goes to sign-up once;
// the client never retries, so this can't loop.
const api = createApi("/api", () => void router.navigate("/signup", { replace: true }));
const router = createBrowserRouter(appRoutes(api));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
