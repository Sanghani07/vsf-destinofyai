import math
from typing import Tuple, Optional
from pydantic import BaseModel

class PDRStep(BaseModel):
    step_detected: bool
    stride_length_m: float
    heading_deg: float
    dx_m: float
    dy_m: float
    timestamp: float

class PedestrianDeadReckoning:
    """
    Pedestrian Dead Reckoning (PDR) Engine.
    Implements peak-detection step counting, Weinberg/Kim stride estimation,
    heading integration, and continuous automatic position updates.
    """
    def __init__(self, k_weinberg: float = 0.42, default_stride_m: float = 0.75):
        self.k_weinberg = k_weinberg
        self.default_stride_m = default_stride_m
        self.last_step_time = 0.0
        self.acc_window = []
        self.min_step_interval_s = 0.28  # Max 3.5 steps/sec

    def process_sample(
        self,
        acc_mag: float,
        heading_deg: float,
        current_x_m: float,
        current_y_m: float,
        timestamp: float
    ) -> Tuple[bool, float, float, Optional[PDRStep]]:
        """
        Processes IMU acceleration sample and updates PDR position if a step is detected.
        Returns: (step_detected, new_x_m, new_y_m, pdr_step_details)
        """
        self.acc_window.append(acc_mag)
        if len(self.acc_window) > 15:
            self.acc_window.pop(0)

        step_detected = False
        new_x = current_x_m
        new_y = current_y_m
        pdr_step = None

        # Check peak step detection condition
        time_delta = timestamp - self.last_step_time
        if len(self.acc_window) >= 5 and time_delta >= self.min_step_interval_s:
            a_max = max(self.acc_window)
            a_min = min(self.acc_window)
            a_range = a_max - a_min

            # Threshold for step peak
            if a_range > 0.45 and acc_mag > (a_max * 0.75):
                step_detected = True
                self.last_step_time = timestamp
                self.acc_window.clear()

                # Weinberg Stride Estimation: L = k * (a_max - a_min)^(1/4)
                stride_len = self.k_weinberg * (a_range ** 0.25)
                stride_len = max(0.45, min(1.2, stride_len))  # Clamped to human range

                # Calculate vector displacement (0 deg = North/+Y, 90 deg = East/+X)
                rad = math.radians(heading_deg)
                dx = stride_len * math.sin(rad)
                dy = stride_len * math.cos(rad)

                new_x = current_x_m + dx
                new_y = current_y_m + dy

                pdr_step = PDRStep(
                    step_detected=True,
                    stride_length_m=round(stride_len, 3),
                    heading_deg=round(heading_deg, 2),
                    dx_m=round(dx, 3),
                    dy_m=round(dy, 3),
                    timestamp=timestamp
                )

        return step_detected, new_x, new_y, pdr_step
