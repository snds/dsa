import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import App from "./App.tsx"
import { ThemeProvider } from "@/components/theme-provider.tsx"
import { TooltipProvider } from "@unicron/ui/tooltip"
import { Toaster } from "@unicron/ui/sonner"

// DSA's accent theme on Unicron (index.css). A page that set its own theme keeps it.
document.documentElement.dataset.theme ??= "dsa"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <TooltipProvider>
        <App />
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>
)
