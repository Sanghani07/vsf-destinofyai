export interface WhatsappConfig {
  id: string;
  tenantId: string;
  venueId: string;
  phoneNumberId: string;
  displayPhoneNumber?: string;
  isActive: boolean;
  createdAt: string;
}

export interface WhatsappSession {
  id: string;
  tenantId: string;
  phoneNumber: string;
  venueId?: string;
  currentLocationId?: string;
  lastDestinationId?: string;
  conversationHistory: { role: 'user' | 'assistant'; text: string; at: string }[];
  updatedAt: string;
}
