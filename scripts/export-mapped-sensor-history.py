#!/usr/bin/env python3
"""Export a NEW CSV with mapped BIM metadata; do not change input readings or primary IDs."""
import argparse,csv,json,os,tempfile
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
INVENTORY=json.loads((ROOT/'shared/confirmedSensorInventory.json').read_text())
FIELDS=['bim_sensor_id','bim_location_code','bim_floor_level','spatial_scope','mapping_provenance']

def export(src,dst):
    if src.resolve()==dst.resolve() or dst.exists():
        raise ValueError('Choose a new output path. Existing files are never overwritten.')
    mapping={r['legacy_sensor_id']:r for r in INVENTORY['bim_sensors']}
    external=INVENTORY['external_rain']
    count=0
    temp=None
    try:
        with src.open('r',encoding='utf-8-sig',newline='') as inp:
            reader=csv.DictReader(inp)
            cols=reader.fieldnames or []
            if not {'sensor_id','timestamp','value'}.issubset(cols) or not ({'zone_id','room_id'}&set(cols)) or set(FIELDS)&set(cols):
                raise ValueError('Expected an original long-format sensor CSV with sensor_id, timestamp, value and zone_id/room_id.')
            with tempfile.NamedTemporaryFile('w',encoding='utf-8',newline='',dir=dst.parent,prefix='.mapped-',delete=False) as out:
                temp=Path(out.name)
                writer=csv.DictWriter(out,fieldnames=cols+FIELDS)
                writer.writeheader()
                for row in reader:
                    if None in row or any(v is None for v in row.values()):raise ValueError('Malformed CSV row')
                    key=row['sensor_id']
                    if key==external['rain_sensor_id']:
                        expected_zone=external['location_code']
                        extras=dict(bim_sensor_id='',bim_location_code=expected_zone,bim_floor_level='',spatial_scope='external',mapping_provenance='external_virtual_weather')
                    elif key in mapping:
                        m=mapping[key];expected_zone=m['legacy_zone_id']
                        extras=dict(bim_sensor_id=m['sensor_id'],bim_location_code=m['location_code'],bim_floor_level=m['floor_level'],spatial_scope='indoor',mapping_provenance='synthetic_demonstration_alias')
                    else:raise ValueError('Unknown legacy sensor: '+key)
                    if any(row.get(k)!=expected_zone for k in ('room_id','zone_id') if k in cols):raise ValueError('Legacy zone mismatch: '+key)
                    writer.writerow({**row,**extras});count+=1
        # Hard-link creates the final name atomically and fails if the destination exists.
        os.link(temp,dst)
        return count
    finally:
        if temp is not None:temp.unlink(missing_ok=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('input',type=Path);p.add_argument('output',type=Path)
    a=p.parse_args()
    try: print(f'Exported {export(a.input,a.output)} readings; original file untouched.')
    except (ValueError,OSError) as e:p.error(str(e))
if __name__=='__main__':main()
