from typing import Dict, List
from fastapi import WebSocket
from app.core.logging import logger

class ConnectionManager:
    """
    Manages active WebSocket client connections subscribing to device updates.
    """
    def __init__(self):
        # Map device_id -> list of active WebSockets
        self.active_connections: Dict[str, List[WebSocket]] = {}

    async def connect(self, device_id: str, websocket: WebSocket) -> None:
        await websocket.accept()
        if device_id not in self.active_connections:
            self.active_connections[device_id] = []
        self.active_connections[device_id].append(websocket)
        logger.info(f"WebSocket client connected to stream updates for device: {device_id}")

    def disconnect(self, device_id: str, websocket: WebSocket) -> None:
        if device_id in self.active_connections:
            self.active_connections[device_id].remove(websocket)
            if not self.active_connections[device_id]:
                del self.active_connections[device_id]
            logger.info(f"WebSocket client disconnected from stream updates for device: {device_id}")

    async def broadcast_device_update(self, device_id: str, message: dict) -> None:
        """
        Sends location updates to all clients subscribing to this device.
        """
        if device_id in self.active_connections:
            connections = self.active_connections[device_id]
            logger.debug(f"Broadcasting update to {len(connections)} clients for device {device_id}")
            
            # Send message to all active listeners
            for ws in list(connections):
                try:
                    await ws.send_json(message)
                except Exception as e:
                    logger.warning(f"Error sending WebSocket update, disconnecting client: {e}")
                    self.disconnect(device_id, ws)


websocket_manager = ConnectionManager()
