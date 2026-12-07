from typing import Tuple

class ExponentialMovingAverage:
    """
    Exponential Moving Average smoothing for x and y coordinates.
    """
    def __init__(self, alpha: float = 0.35):
        """
        alpha: weight of the current observation. Must be in (0, 1].
        """
        if not (0.0 < alpha <= 1.0):
            raise ValueError("alpha must be in range (0, 1]")
        self.alpha = alpha

    def smooth(
        self, 
        current_pos: Tuple[float, float], 
        previous_pos: Tuple[float, float]
    ) -> Tuple[float, float]:
        """
        Smooths coordinates using EMA.
        """
        curr_x, curr_y = current_pos
        prev_x, prev_y = previous_pos
        
        smoothed_x = (self.alpha * curr_x) + ((1.0 - self.alpha) * prev_x)
        smoothed_y = (self.alpha * curr_y) + ((1.0 - self.alpha) * prev_y)
        
        return smoothed_x, smoothed_y
