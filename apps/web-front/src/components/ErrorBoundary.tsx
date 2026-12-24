'use client';

import React from 'react';
import { Button } from '@/components/ui/button';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[ErrorBoundary]', error, errorInfo.componentStack);
  }

  handleReload = () => {
    // Rechargement complet voulu : après un crash, on repart d'un état React
    // neuf, ce qu'une navigation côté client (router) ne fait pas. Vers /home
    // (page avec navigation ; un utilisateur connecté y retrouve ses menus),
    // pas vers la page d'attente `/` qui n'en a aucune.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = '/home';
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center min-h-screen p-6 text-center">
          <h1 className="text-2xl font-bold mb-4">
            Une erreur inattendue est survenue
          </h1>
          <p className="text-muted-foreground mb-6">
            L'application a rencontre un probleme. Veuillez rafraichir la page.
          </p>
          <Button onClick={this.handleReload}>Retour a l'accueil</Button>
        </div>
      );
    }

    return this.props.children;
  }
}
