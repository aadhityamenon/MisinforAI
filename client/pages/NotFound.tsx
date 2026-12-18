import { Link, useLocation } from "react-router-dom";
import { useEffect } from "react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="container flex min-h-[50vh] flex-col items-start justify-center pt-16">
      <p className="kicker">Error 404</p>
      <h1 className="mt-3 font-display text-5xl font-semibold tracking-tight">This page never ran.</h1>
      <p className="mt-3 text-muted-foreground">
        Nothing lives at <span className="font-mono text-foreground">{location.pathname}</span>.
      </p>
      <Link to="/" className="mt-6 underline decoration-border underline-offset-4 hover:decoration-foreground">
        Back to the front page
      </Link>
    </div>
  );
};

export default NotFound;
