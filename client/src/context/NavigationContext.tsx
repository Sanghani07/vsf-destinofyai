import React, { createContext, useContext, useState, ReactNode } from 'react';

interface NavigationContextType {
  activeFloorId: string | null;
  setActiveFloorId: (id: string | null) => void;
  completedStepIndex: number;
  setCompletedStepIndex: (idx: number) => void;
  language: string;
  setLanguage: (lang: string) => void;
}

const NavigationContext = createContext<NavigationContextType | undefined>(undefined);

export const NavigationProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [activeFloorId, setActiveFloorId] = useState<string | null>(null);
  const [completedStepIndex, setCompletedStepIndex] = useState<number>(0);
  const [language, setLanguage] = useState<string>('en');

  return (
    <NavigationContext.Provider
      value={{
        activeFloorId,
        setActiveFloorId,
        completedStepIndex,
        setCompletedStepIndex,
        language,
        setLanguage,
      }}
    >
      {children}
    </NavigationContext.Provider>
  );
};

export const useNavigationContext = () => {
  const context = useContext(NavigationContext);
  if (!context) {
    throw new Error('useNavigationContext must be used within a NavigationProvider');
  }
  return context;
};
