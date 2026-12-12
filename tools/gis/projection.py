"""Exact WGS84 (EPSG:4326) <-> UTM Zone 43N (EPSG:32643) and local metric game coordinates.

Game coordinate contract (ADR-003):
- Units: meters
- +X: East (easting - ORIGIN_EASTING)
- +Y: Up   (elevation_asl - ORIGIN_ELEVATION)
- +Z: South (-(northing - ORIGIN_NORTHING)), so -Z points North toward the Margalla Hills.
"""

from __future__ import annotations

import math

# WGS84 ellipsoid constants
WGS84_A = 6378137.0
WGS84_F = 1.0 / 298.257223563
WGS84_E2 = WGS84_F * (2.0 - WGS84_F)
WGS84_EP2 = WGS84_E2 / (1.0 - WGS84_E2)

# UTM Zone 43N (EPSG:32643)
UTM_K0 = 0.9996
UTM_ZONE = 43
UTM_LON0_DEG = (UTM_ZONE - 1) * 6 - 180 + 3  # 75.0 degrees East
UTM_LON0_RAD = math.radians(UTM_LON0_DEG)
UTM_FALSE_EASTING = 500000.0
UTM_FALSE_NORTHING = 0.0

# Fixed local origin at central Sector H-12 academic core (33.6448 N, 72.9905 E)
ORIGIN_LAT = 33.6448
ORIGIN_LON = 72.9905
ORIGIN_ELEVATION_M = 512.0


def wgs84_to_utm43n(lat_deg: float, lon_deg: float) -> tuple[float, float]:
    """Convert WGS84 latitude/longitude (degrees) to EPSG:32643 (easting, northing) in meters."""
    lat = math.radians(lat_deg)
    lon = math.radians(lon_deg)

    sin_lat = math.sin(lat)
    cos_lat = math.cos(lat)
    tan_lat = math.tan(lat)

    n = WGS84_A / math.sqrt(1.0 - WGS84_E2 * sin_lat * sin_lat)
    t = tan_lat * tan_lat
    c = WGS84_EP2 * cos_lat * cos_lat
    a = cos_lat * (lon - UTM_LON0_RAD)

    e2 = WGS84_E2
    e4 = e2 * e2
    e6 = e4 * e2

    m = WGS84_A * (
        (1.0 - e2 / 4.0 - 3.0 * e4 / 64.0 - 5.0 * e6 / 256.0) * lat
        - (3.0 * e2 / 8.0 + 3.0 * e4 / 32.0 + 45.0 * e6 / 1024.0) * math.sin(2.0 * lat)
        + (15.0 * e4 / 256.0 + 45.0 * e6 / 1024.0) * math.sin(4.0 * lat)
        - (35.0 * e6 / 3072.0) * math.sin(6.0 * lat)
    )

    a2 = a * a
    a3 = a2 * a
    a4 = a2 * a2
    a5 = a4 * a
    a6 = a4 * a2

    easting = UTM_FALSE_EASTING + UTM_K0 * n * (
        a
        + (1.0 - t + c) * a3 / 6.0
        + (5.0 - 18.0 * t + t * t + 72.0 * c - 58.0 * WGS84_EP2) * a5 / 120.0
    )

    northing = UTM_FALSE_NORTHING + UTM_K0 * (
        m
        + n
        * tan_lat
        * (
            a2 / 2.0
            + (5.0 - t + 9.0 * c + 4.0 * c * c) * a4 / 24.0
            + (61.0 - 58.0 * t + t * t + 600.0 * c - 330.0 * WGS84_EP2) * a6 / 720.0
        )
    )

    return easting, northing


def utm43n_to_wgs84(easting: float, northing: float) -> tuple[float, float]:
    """Convert EPSG:32643 (easting, northing) in meters back to WGS84 (lat, lon) in degrees."""
    x = easting - UTM_FALSE_EASTING
    y = northing - UTM_FALSE_NORTHING

    e2 = WGS84_E2
    e4 = e2 * e2
    e6 = e4 * e2
    e1 = (1.0 - math.sqrt(1.0 - e2)) / (1.0 + math.sqrt(1.0 - e2))

    m = y / UTM_K0
    mu = m / (WGS84_A * (1.0 - e2 / 4.0 - 3.0 * e4 / 64.0 - 5.0 * e6 / 256.0))

    phi1 = (
        mu
        + (3.0 * e1 / 2.0 - 27.0 * (e1**3) / 32.0) * math.sin(2.0 * mu)
        + (21.0 * (e1**2) / 16.0 - 55.0 * (e1**4) / 32.0) * math.sin(4.0 * mu)
        + (151.0 * (e1**3) / 96.0) * math.sin(6.0 * mu)
        + (1097.0 * (e1**4) / 512.0) * math.sin(8.0 * mu)
    )

    sin_phi1 = math.sin(phi1)
    cos_phi1 = math.cos(phi1)
    tan_phi1 = math.tan(phi1)

    n1 = WGS84_A / math.sqrt(1.0 - e2 * sin_phi1 * sin_phi1)
    t1 = tan_phi1 * tan_phi1
    c1 = WGS84_EP2 * cos_phi1 * cos_phi1
    r1 = WGS84_A * (1.0 - e2) / ((1.0 - e2 * sin_phi1 * sin_phi1) ** 1.5)
    d = x / (n1 * UTM_K0)

    d2 = d * d
    d3 = d2 * d
    d4 = d2 * d2
    d5 = d4 * d
    d6 = d4 * d2

    lat = phi1 - (n1 * tan_phi1 / r1) * (
        d2 / 2.0
        - (5.0 + 3.0 * t1 + 10.0 * c1 - 4.0 * c1 * c1 - 9.0 * WGS84_EP2) * d4 / 24.0
        + (61.0 + 90.0 * t1 + 298.0 * c1 + 45.0 * t1 * t1 - 252.0 * WGS84_EP2 - 3.0 * c1 * c1)
        * d6
        / 720.0
    )

    lon = UTM_LON0_RAD + (
        d
        - (1.0 + 2.0 * t1 + c1) * d3 / 6.0
        + (5.0 - 2.0 * c1 + 28.0 * t1 - 3.0 * c1 * c1 + 8.0 * WGS84_EP2 + 24.0 * t1 * t1)
        * d5
        / 120.0
    ) / cos_phi1

    return math.degrees(lat), math.degrees(lon)


ORIGIN_EASTING, ORIGIN_NORTHING = wgs84_to_utm43n(ORIGIN_LAT, ORIGIN_LON)


def wgs84_to_local(lat_deg: float, lon_deg: float) -> tuple[float, float]:
    """Return local metric horizontal coordinates (x_east, z_south) relative to H-12 origin."""
    easting, northing = wgs84_to_utm43n(lat_deg, lon_deg)
    x_east = easting - ORIGIN_EASTING
    z_south = -(northing - ORIGIN_NORTHING)
    return round(x_east, 3), round(z_south, 3)


def local_to_wgs84(x_east: float, z_south: float) -> tuple[float, float]:
    """Inverse transform from local metric (x_east, z_south) to WGS84 (lat, lon)."""
    easting = ORIGIN_EASTING + x_east
    northing = ORIGIN_NORTHING - z_south
    return utm43n_to_wgs84(easting, northing)
