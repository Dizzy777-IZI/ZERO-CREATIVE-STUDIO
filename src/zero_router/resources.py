"""Hard ceilings and measured-usage validation for future media workers.

These checks are primitives only until a concrete worker calls them with
measured values. Client-provided estimates must never be treated as authority.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class ResourceLimits:
    max_input_bytes: int = 512 * 1024 * 1024
    max_output_bytes: int = 512 * 1024 * 1024
    max_pixels: int = 100_000_000
    max_video_duration_ms: int = 10 * 60 * 1000
    max_video_frames: int = 18_000
    max_execution_seconds: int = 300

    def __post_init__(self) -> None:
        ceilings = {
            "max_input_bytes": 512 * 1024 * 1024,
            "max_output_bytes": 512 * 1024 * 1024,
            "max_pixels": 100_000_000,
            "max_video_duration_ms": 10 * 60 * 1000,
            "max_video_frames": 18_000,
            "max_execution_seconds": 300,
        }
        for name, ceiling in ceilings.items():
            value = getattr(self, name)
            if type(value) is not int or not 1 <= value <= ceiling:
                raise ValueError(f"{name} must be an integer between 1 and {ceiling}.")


@dataclass(frozen=True)
class ResourceUsage:
    input_bytes: int = 0
    output_bytes: int = 0
    pixels: int = 0
    video_duration_ms: int = 0
    video_frames: int = 0
    execution_seconds: int = 0

    def __post_init__(self) -> None:
        for name in self.__dataclass_fields__:
            value = getattr(self, name)
            if type(value) is not int or value < 0:
                raise ValueError(f"{name} must be a non-negative integer.")

    def validate_against(self, limits: ResourceLimits) -> None:
        if not isinstance(limits, ResourceLimits):
            raise TypeError("limits must be ResourceLimits.")
        pairs = (
            ("input_bytes", limits.max_input_bytes),
            ("output_bytes", limits.max_output_bytes),
            ("pixels", limits.max_pixels),
            ("video_duration_ms", limits.max_video_duration_ms),
            ("video_frames", limits.max_video_frames),
            ("execution_seconds", limits.max_execution_seconds),
        )
        exceeded = [name for name, ceiling in pairs if getattr(self, name) > ceiling]
        if exceeded:
            raise ResourceLimitExceeded("Resource limit exceeded: " + ", ".join(exceeded))


class ResourceLimitExceeded(RuntimeError):
    """Raised when measured worker usage exceeds a configured hard ceiling."""

    code = "RESOURCE_LIMIT_EXCEEDED"
