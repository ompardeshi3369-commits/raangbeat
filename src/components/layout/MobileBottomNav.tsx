import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Home,
  Globe,
  Search,
  Library,
  Menu,
  Users,
  Youtube,
  Wand2,
  User,
  LogOut,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

/**
 * Mobile-only (< md) Apple-style bottom navigation bar with a quick "More" sheet
 * for secondary links, theme switching, profile access, and sign out.
 */
export function MobileBottomNav() {
  const location = useLocation();
  const { signOut } = useAuth();
  const [showMore, setShowMore] = useState(false);

  const isActive = (path: string) => location.pathname === path;

  const secondaryLinks = [
    { to: "/artists", label: "Artists", icon: Users },
    { to: "/youtube", label: "Music Videos", icon: Youtube },
    { to: "/home?ai=true", label: "AI For You", icon: Wand2 },
    { to: "/profile", label: "Profile", icon: User },
  ];

  return (
    <>
      {/* Backdrop & More Sheet */}
      {showMore && (
        <div
          className="fixed inset-0 z-50 md:hidden bg-black/60 backdrop-blur-sm animate-fade-in"
          onClick={() => setShowMore(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-16 left-3 right-3 rounded-2xl bg-[#10121c]/95 backdrop-blur-2xl border border-white/12 p-4 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <span className="text-xs font-semibold uppercase tracking-[0.18em] text-white/60">
                RAANG BEAT Menu
              </span>
              <button
                type="button"
                onClick={() => setShowMore(false)}
                className="p-1.5 rounded-full bg-white/10 text-white/70 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {secondaryLinks.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setShowMore(false)}
                  className={cn(
                    "flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-sm font-medium transition-colors",
                    isActive(item.to)
                      ? "bg-primary/20 border-primary/40 text-primary"
                      : "bg-white/[0.04] border-white/10 text-white/85"
                  )}
                >
                  <item.icon className="w-4 h-4 flex-shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              ))}
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10">
              <ThemeToggle showName />
              <button
                type="button"
                onClick={() => {
                  setShowMore(false);
                  signOut();
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-destructive/15 border border-destructive/30 text-destructive text-xs font-semibold"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 md:hidden bg-[#0b0d16]/90 backdrop-blur-2xl border-t border-white/10 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 items-center h-14 px-1">
          <Link
            to="/home"
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl transition-colors",
              isActive("/home") ? "text-primary" : "text-white/55"
            )}
          >
            <Home className="w-5 h-5" />
            <span className="text-[10px] font-medium">Home</span>
          </Link>

          <Link
            to="/discover"
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl transition-colors",
              isActive("/discover") ? "text-primary" : "text-white/55"
            )}
          >
            <Globe className="w-5 h-5" />
            <span className="text-[10px] font-medium">Discover</span>
          </Link>

          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("open-command-search"))}
            className="flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl text-white/60 active:text-primary transition-colors"
          >
            <Search className="w-5 h-5" />
            <span className="text-[10px] font-medium">Search</span>
          </button>

          <Link
            to="/library"
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl transition-colors",
              isActive("/library") ? "text-primary" : "text-white/55"
            )}
          >
            <Library className="w-5 h-5" />
            <span className="text-[10px] font-medium">Library</span>
          </Link>

          <button
            type="button"
            onClick={() => setShowMore((prev) => !prev)}
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl transition-colors",
              showMore ? "text-primary" : "text-white/55"
            )}
          >
            <Menu className="w-5 h-5" />
            <span className="text-[10px] font-medium">More</span>
          </button>
        </div>
      </nav>
    </>
  );
}
