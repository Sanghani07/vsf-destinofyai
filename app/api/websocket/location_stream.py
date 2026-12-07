import json
import time
from uuid import UUID
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query, status
from app.websocket.manager import websocket_manager
from app.core.config import settings
from app.core.logging import logger
from app.database.session import SessionLocal
from app.database.repositories import HospitalRepository
from app.schemas.positioning import WifiScanRequest, WifiScanMeasurement
from app.services.positioning_service import PositioningService

router = APIRouter()

@router.websocket("/location/{device_id}")
async def websocket_endpoint(
    websocket: WebSocket,
    device_id: str,
    api_key: str = Query(..., description="API Key for validation")
):
    """
    WebSocket endpoint to stream real-time location updates for a specific device.
    Supports incoming scan messages to compute & push live positioning updates.
    """
    if api_key != settings.API_KEY:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Invalid API Key")
        logger.warning(f"WebSocket connection rejected for device {device_id}: Invalid API Key")
        return

    await websocket_manager.connect(device_id, websocket)

    try:
        while True:
            data = await websocket.receive_text()
            try:
                payload = json.loads(data)
                # If incoming message contains scan data, trigger positioning engine calculation
                if isinstance(payload, dict) and (payload.get("action") == "scan" or "wifi" in payload):
                    db = SessionLocal()
                    try:
                        raw_hosp_id = payload.get("hospital_id")
                        hosp_uuid = None
                        if raw_hosp_id:
                            try:
                                hosp_uuid = UUID(str(raw_hosp_id))
                            except ValueError:
                                hosp_uuid = None

                        if not hosp_uuid or not HospitalRepository.get_by_id(db, hosp_uuid):
                            hospitals = HospitalRepository.list_all(db)
                            if hospitals:
                                hosp_uuid = hospitals[0].id
                            else:
                                hosp = HospitalRepository.create(db, "Destinofy General Hospital")
                                hosp_uuid = hosp.id

                        wifi_list = []
                        for m in payload.get("wifi", []):
                            if isinstance(m, dict) and "bssid" in m and "rssi" in m:
                                wifi_list.append(WifiScanMeasurement(
                                    bssid=m["bssid"],
                                    rssi=m["rssi"],
                                    rtt_distance_m=m.get("rtt_distance_m")
                                ))

                        client_ip = (
                            payload.get("client_ip")
                            or websocket.headers.get("x-forwarded-for")
                            or websocket.headers.get("x-real-ip")
                            or (websocket.client.host if websocket.client else None)
                        )

                        scan_req = WifiScanRequest(
                            device_id=device_id,
                            hospital_id=hosp_uuid,
                            wifi=wifi_list,
                            gps_lat=payload.get("gps_lat"),
                            gps_lon=payload.get("gps_lon"),
                            gps_accuracy_m=payload.get("gps_accuracy_m"),
                            client_ip=client_ip
                        )

                        # Process scan & broadcast location update
                        location_resp = await PositioningService.process_wifi_scan(db=db, scan=scan_req, filter_type="particle")

                        # Emit structured position_update event for new enterprise IPS architecture
                        pos_update_payload = {
                            "event": "position_update",
                            "x": location_resp.x,
                            "y": location_resp.y,
                            "floor": location_resp.floor,
                            "heading": 0.0,
                            "speed": 0.0,
                            "confidence": location_resp.confidence,
                            "mode": "INDOOR_IPS" if location_resp.status != "SIGNAL_UNAVAILABLE" else "OUTDOOR_GPS",
                            "status_message": location_resp.status_message,
                            "timestamp": location_resp.timestamp.timestamp() if hasattr(location_resp.timestamp, "timestamp") else time.time()
                        }
                        await websocket_manager.broadcast_device_update(device_id, pos_update_payload)
                    finally:
                        db.close()

            except json.JSONDecodeError:
                pass
            except Exception as e:
                logger.error(f"Error processing WS scan message for {device_id}: {e}")

    except WebSocketDisconnect:
        websocket_manager.disconnect(device_id, websocket)
    except Exception as e:
        logger.error(f"WebSocket error for device {device_id}: {e}")
        websocket_manager.disconnect(device_id, websocket)
