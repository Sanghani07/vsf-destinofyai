import numpy as np
from typing import Tuple
from app.core.logging import logger

def detect_and_handle_outlier(
    current_pos: Tuple[float, float],
    previous_pos: Tuple[float, float],
    dt: float,
    max_speed_mps: float = 4.0
) -> Tuple[Tuple[float, float], bool, float]:
    """
    Checks if the displacement between previous_pos and current_pos is physically plausible
    given the elapsed time dt and max_speed_mps.
    
    If it is an outlier (speed > max_speed_mps):
    - Capping/gating: Clamps the new position to a maximum allowable distance in the direction of the jump.
    - Lowers confidence by returning a confidence multiplier (e.g., 0.5).
    
    Returns:
        adjusted_position: Tuple[float, float]
        is_outlier: bool
        confidence_multiplier: float
    """
    if dt <= 0.0:
        return current_pos, False, 1.0

    curr_x, curr_y = current_pos
    prev_x, prev_y = previous_pos

    # Calculate distance
    dx = curr_x - prev_x
    dy = curr_y - prev_y
    distance = float(np.sqrt(dx ** 2 + dy ** 2))
    
    # Calculate speed
    speed = distance / dt
    
    if speed > max_speed_mps:
        # Outlier detected!
        max_distance = max_speed_mps * dt
        logger.warning(
            f"Outlier detected! Distance: {distance:.2f}m in {dt:.2f}s implies speed {speed:.2f} m/s (Limit: {max_speed_mps} m/s)"
        )
        
        # Clamp the displacement vector
        if distance > 0.0:
            scale = max_distance / distance
            clamped_x = prev_x + (dx * scale)
            clamped_y = prev_y + (dy * scale)
            adjusted_pos = (float(clamped_x), float(clamped_y))
        else:
            adjusted_pos = previous_pos

        # Return the clamped position, outlier flag=True, and a 0.5 confidence penalty multiplier
        return adjusted_pos, True, 0.5

    return current_pos, False, 1.0
