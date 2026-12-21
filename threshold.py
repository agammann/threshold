import argparse
import json
import math
from datetime import date
from pathlib import Path

FIELDS = {"width_cm": ("minimum clear width", "min"), "step_cm": ("maximum step height", "max"), "turn_cm": ("minimum turning space", "min")}

def valid_number(value):
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        return value >= 0
    if isinstance(value, float):
        return value >= 0 and math.isfinite(value)
    return False

def measurement_date(value):
    if not isinstance(value, str):
        return None
    try:
        parsed = date.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.isoformat() == value else None

def compare(card, criteria, today=None):
    return [line for _, line, _ in _comparisons(card, criteria, today)]

def visit_notes(card, criteria, today=None):
    groups = {'within': [], 'outside': [], 'unknown': [], 'no criterion': []}
    missing = 0
    for status, line, is_missing in _comparisons(card, criteria, today):
        if is_missing:
            missing += 1
        groups[status].append(line)
    summary = ', '.join(f'{len(lines)} {status}' for status, lines in groups.items())
    summary += f'. Missing measurements: {missing}.'
    order = ('outside', 'unknown', 'within', 'no criterion')
    return summary, [line for status in order for line in groups[status]]

def _comparisons(card, criteria, today):
    if not isinstance(card, dict) or not isinstance(criteria, dict):
        raise ValueError('route and criteria must be objects')
    if card.get('route') is not None and not isinstance(card['route'], str):
        raise ValueError('route name must be text')
    today = today or date.today()
    for key, (label, direction) in FIELDS.items():
        criterion = criteria.get(key)
        measurement = card.get(key)
        if criterion is not None and not valid_number(criterion):
            raise ValueError(f'{key}: invalid criterion')
        if measurement is not None and not isinstance(measurement, dict):
            raise ValueError(f'{key}: invalid measurement object')
        value = measurement.get('value') if measurement is not None else None
        if value is not None and not valid_number(value):
            raise ValueError(f'{key}: invalid measurement')
        status = 'no criterion' if criterion is None else 'unknown'
        parts = []
        if criterion is None:
            parts.append('no criterion supplied. Consider whether to ask about it.')
        if value is None:
            parts.append('unknown measurement. Ask the venue for a measurement and date.')
            if criterion is not None:
                limit = 'at least' if direction == 'min' else 'at most'
                parts.append(f'Is the {label} {limit} {criterion} cm?')
        else:
            if criterion is not None:
                meets = value >= criterion if direction == 'min' else value <= criterion
                status = 'within' if meets else 'outside'
                parts.append(f'{value} cm is {status} your {criterion} cm criterion.')
            else:
                parts.append(f'Measurement recorded as {value} cm.')
            measured = measurement_date(measurement.get('date'))
            if measured is None:
                parts.append('date unknown or invalid. Ask when this was measured.')
            else:
                age = (today - measured).days
                if age < 0:
                    parts.append(f'future date {measured}. Verify the date.')
                else:
                    parts.append(f'Measured {measured} ({age} days ago).')
                    if age > 365:
                        parts.append('This is over a year old. Ask for an update.')
            source = measurement.get('source')
            source = source.strip() if isinstance(source, str) else ''
            if source:
                parts.append(f'Source: {source}.')
            else:
                parts.append('source unknown. Ask how it was measured.')
            parts.append('Confirm before visiting.')
        yield status, f"{label}: {' '.join(parts)}", value is None

def reject_constant(value):
    raise ValueError(f'non-finite JSON number: {value}')

def _read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'), parse_constant=reject_constant)

if __name__ == '__main__':
    p = argparse.ArgumentParser(description='Compare a route with private criteria, locally.')
    p.add_argument('route', type=Path)
    p.add_argument('criteria', type=Path)
    args = p.parse_args()
    try:
        route = _read_json(args.route)
        criteria = _read_json(args.criteria)
        summary, lines = visit_notes(route, criteria)
        print('VISIT NOTES - not an access or safety guarantee')
        name = route.get('route') or ''
        print('Route:', name if name.strip() else 'unnamed')
        print('Personal criteria:', summary)
        for line in lines:
            print('-', line)
    except (ValueError, OSError, AttributeError) as e:
        p.exit(2, f'Error: {e}\n')
