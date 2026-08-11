"""Deterministic Nominatim validation, provenance, ambiguity, and persistence tests."""
import hashlib, json
from pathlib import Path
import httpx, pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from app.api.geocode import get_geocode_adapter
from app.models import Entity, EntityEvidence, EntityType, Investigation, Relationship, RelationshipEvidence
from app.services.geocode_adapter import GeocodeAdapter, GeocodeResponseError, GeocodeValidationError, normalize_coordinates, parse_us_address
from test_api import make_client
RESULT={"place_id":100,"osm_type":"node","osm_id":4242,"lat":"32.7554881","lon":"-97.3307656","class":"amenity","type":"cafe","importance":0.8,"name":"KCL Coffee","display_name":"KCL Coffee, 100 Main Street, Fort Worth, Texas, 76102, United States","namedetails":{"name":"KCL Coffee"},"boundingbox":["32.75","32.76","-97.34","-97.32"],"address":{"house_number":"100","road":"Main Street","city":"Fort Worth","state":"Texas","postcode":"76102","country":"United States"}}
class FakeClient:
 def __init__(self,payload=None,status=200): self.payload=[RESULT] if payload is None else payload; self.status=status; self.requests=[]
 def get(self,url,params=None):
  self.requests.append(dict(params or {})); payload=self.payload.pop(0) if self.payload and isinstance(self.payload[0],list) else self.payload
  return httpx.Response(self.status,json=payload,request=httpx.Request("GET",url,params=params))
@pytest.mark.parametrize("kind",[EntityType.BUSINESS,EntityType.ADDRESS,EntityType.PLACE])
def test_supported_entity_validation(kind): assert GeocodeAdapter.validate(kind,"  KCL Coffee  ")=="KCL Coffee"
def test_unsupported_entity_rejected():
 with pytest.raises(GeocodeValidationError): GeocodeAdapter.validate(EntityType.DOMAIN,"example.com")
@pytest.mark.parametrize("lat,lon",[("91","0"),("0","181"),("NaN","0")])
def test_invalid_coordinate_rejected(lat,lon):
 with pytest.raises(GeocodeResponseError): normalize_coordinates(lat,lon)
def seed(path:Path,kind:EntityType,value:str):
 engine=create_engine(f"sqlite:///{path}")
 with Session(engine) as session:
  inv=Investigation(name="Geo",target=value); session.add(inv); session.flush(); entity=Entity(investigation_id=inv.id,entity_type=kind,value=value,normalized_value=value.casefold()); session.add(entity); session.commit(); return inv.id,entity.id
def client_for(path,payload=None):
 client=make_client(path); client.app.dependency_overrides[get_geocode_adapter]=lambda:GeocodeAdapter(FakeClient(payload),min_interval=0); return client
@pytest.mark.parametrize("kind,value",[(EntityType.BUSINESS,"KCL Coffee"),(EntityType.PLACE,"KCL Coffee")])
def test_geocode_persists_same_case_entities_relationships_evidence_and_deduplicates(tmp_path,kind,value):
 path=tmp_path/f"{kind.value}.db"
 with make_client(path): pass
 iid,eid=seed(path,kind,value)
 with client_for(path) as client:
  endpoint=f"/investigations/{iid}/transforms/geocode"; first,second=client.post(endpoint,json={"entity_id":eid}),client.post(endpoint,json={"entity_id":eid}); detail=client.get(f"/investigations/{iid}").json()
 assert first.status_code==second.status_code==200 and first.json()["status"]=="RESOLVED"
 assert {kind.value,"ADDRESS","LOCATION"}<={item["entity_type"] for item in detail["entities"]}
 location=next(item for item in detail["entities"] if item["entity_type"]=="LOCATION"); assert location["normalized_value"]=="32.755488,-97.330766" and json.loads(location["attributes"])["latitude"]==32.755488
 expected={"GEOCODES_TO","HAS_ADDRESS"} if kind==EntityType.PLACE else {"HAS_LOCATION","LOCATED_AT","GEOCODES_TO"}; assert {item["relationship_type"] for item in detail["relationships"]}==expected
 assert len(detail["evidence"])==1; evidence=detail["evidence"][0]; assert hashlib.sha256(evidence["raw_data"].encode()).hexdigest()==evidence["sha256"] and evidence["source_name"]=="OpenStreetMap Nominatim"
 with Session(create_engine(f"sqlite:///{path}")) as session: assert len(session.scalars(select(RelationshipEvidence).where(RelationshipEvidence.evidence_id==evidence["id"])).all())==len(detail["relationships"])
def test_address_geocodes_directly_without_duplicate_address(tmp_path):
 path=tmp_path/"address.db"
 with make_client(path): pass
 value="100 Main Street, Fort Worth, Texas, 76102, United States"; iid,eid=seed(path,EntityType.ADDRESS,value)
 with client_for(path,[{**RESULT,"name":value,"namedetails":{"name":value}}]) as client: response=client.post(f"/investigations/{iid}/transforms/geocode",json={"entity_id":eid}); detail=client.get(f"/investigations/{iid}").json()
 assert response.status_code==200 and len([x for x in detail["entities"] if x["entity_type"]=="ADDRESS"])==1 and {x["relationship_type"] for x in detail["relationships"]}=={"GEOCODES_TO"}
def test_ambiguous_candidates_create_no_false_certainty(tmp_path):
 path=tmp_path/"ambiguous.db"
 with make_client(path): pass
 iid,eid=seed(path,EntityType.BUSINESS,"KCL Coffee"); second={**RESULT,"osm_id":4243,"display_name":"KCL Coffee, Another City"}
 with client_for(path,[RESULT,second]) as client: response=client.post(f"/investigations/{iid}/transforms/geocode",json={"entity_id":eid}); detail=client.get(f"/investigations/{iid}").json()
 assert response.status_code==409 and "GEOCODE_AMBIGUOUS" in response.json()["detail"] and detail["relationships"]==[] and detail["evidence"]==[]
def test_geocode_failure_preserves_existing_graph(tmp_path):
 path=tmp_path/"failure.db"
 with make_client(path): pass
 iid,eid=seed(path,EntityType.BUSINESS,"Missing")
 with client_for(path,[]) as client: failed=client.post(f"/investigations/{iid}/transforms/geocode",json={"entity_id":eid}); detail=client.get(f"/investigations/{iid}").json()
 assert failed.status_code==404 and len(detail["entities"])==1 and detail["relationships"]==[]

REGRESSION_ADDRESS="9143 Grapevine Hwy #620, North Richland Hills, TX 76180"
REGRESSION_RESULT={**RESULT,"lat":"32.8351","lon":"-97.2228","name":"9143 Grapevine Highway","display_name":"9143, Grapevine Highway, North Richland Hills, Tarrant County, Texas, 76180, United States","address":{"house_number":"9143","road":"Grapevine Highway","city":"North Richland Hills","state":"Texas","ISO3166-2-lvl4":"US-TX","postcode":"76180","country":"United States"}}

@pytest.mark.parametrize("value",[REGRESSION_ADDRESS,"9143 Grapevine Hwy Suite 620, North Richland Hills, TX 76180","9143 Grapevine Hwy Ste. 620, North Richland Hills, TX 76180","9143 Grapevine Hwy Unit 620, North Richland Hills, TX 76180"])
def test_us_address_normalization_and_unit_removal(value):
 parsed=parse_us_address(value)
 assert parsed.components=={"street":"9143 Grapevine Hwy","city":"North Richland Hills","state":"TX","postalcode":"76180"}
 assert parsed.without_unit=="9143 Grapevine Hwy, North Richland Hills, TX 76180" and parsed.unit_removed

def test_structured_then_free_form_then_unit_stripped_fallback(tmp_path):
 path=tmp_path/"unit.db"
 with make_client(path): pass
 iid,eid=seed(path,EntityType.ADDRESS,REGRESSION_ADDRESS); fake=FakeClient([[],[],[REGRESSION_RESULT]])
 client=make_client(path); client.app.dependency_overrides[get_geocode_adapter]=lambda:GeocodeAdapter(fake,min_interval=0)
 with client as api:
  response=api.post(f"/investigations/{iid}/transforms/geocode",json={"entity_id":eid}); detail=api.get(f"/investigations/{iid}").json()
 assert response.status_code==200 and response.json()["status"]=="RESOLVED"
 assert len(fake.requests)==3 and "q" not in fake.requests[0] and fake.requests[0]["street"]=="9143 Grapevine Hwy"
 assert fake.requests[1]["q"]==REGRESSION_ADDRESS and fake.requests[2]["street"]=="9143 Grapevine Hwy"
 assert all(request["countrycodes"]=="us" for request in fake.requests)
 assert all(not ("q" in request and "street" in request) for request in fake.requests)
 assert len([item for item in detail["entities"] if item["entity_type"]=="ADDRESS" and item["value"]==REGRESSION_ADDRESS])==1
 assert detail["investigation"]["id"]==iid and {item["relationship_type"] for item in detail["relationships"]}=={"GEOCODES_TO"}
 evidence=json.loads(detail["evidence"][0]["raw_data"])
 assert evidence["original_query"]["queried_value"]==REGRESSION_ADDRESS and evidence["fallback_method_used"]=="unit_stripped_structured"
 assert evidence["structured_components_used"]["postalcode"]=="76180" and evidence["retrieved_result"]["osm_id"]==4242

def test_unrelated_address_candidate_is_rejected(tmp_path):
 path=tmp_path/"unrelated.db"
 with make_client(path): pass
 iid,eid=seed(path,EntityType.ADDRESS,REGRESSION_ADDRESS)
 unrelated={**REGRESSION_RESULT,"address":{**REGRESSION_RESULT["address"],"house_number":"100","postcode":"99999"}}
 with client_for(path,[unrelated]) as client: response=client.post(f"/investigations/{iid}/transforms/geocode",json={"entity_id":eid})
 assert response.status_code==409 and "GEOCODE_AMBIGUOUS" in response.json()["detail"]

def test_regression_address_location_and_evidence_survive_reopen_without_duplicates(tmp_path):
 path=tmp_path/"grapevine.db"
 with make_client(path): pass
 iid,eid=seed(path,EntityType.ADDRESS,REGRESSION_ADDRESS)
 with client_for(path,[REGRESSION_RESULT]) as client:
  first=client.post(f"/investigations/{iid}/transforms/geocode",json={"entity_id":eid})
  second=client.post(f"/investigations/{iid}/transforms/geocode",json={"entity_id":eid})
 assert first.status_code==second.status_code==200
 assert first.json()["status"]==second.json()["status"]=="RESOLVED"

 # A new application and engine model a backend restart/reopen rather than relying
 # on objects remaining in the transform request's SQLAlchemy identity map.
 with make_client(path) as reopened:
  response=reopened.get(f"/investigations/{iid}")
 assert response.status_code==200
 detail=response.json()
 addresses=[item for item in detail["entities"] if item["entity_type"]=="ADDRESS"]
 locations=[item for item in detail["entities"] if item["entity_type"]=="LOCATION"]
 assert len(locations)==1
 source_address=next(item for item in addresses if item["id"]==eid)
 assert locations[0]["value"]==locations[0]["normalized_value"]=="32.835100,-97.222800"
 facts=json.loads(locations[0]["attributes"])
 assert facts["latitude"]==32.8351 and facts["longitude"]==-97.2228
 links=[item for item in detail["relationships"] if item["relationship_type"]=="GEOCODES_TO"]
 assert len(links)==1
 assert links[0]["source_entity_id"]==source_address["id"] and links[0]["target_entity_id"]==locations[0]["id"]
 assert len(detail["evidence"])==1
 with Session(create_engine(f"sqlite:///{path}")) as session:
  assert session.scalar(select(Entity).where(Entity.id==locations[0]["id"])) is not None
  assert session.scalar(select(Relationship).where(Relationship.id==links[0]["id"])) is not None
  assert session.scalar(select(EntityEvidence).where(EntityEvidence.entity_id==locations[0]["id"],EntityEvidence.evidence_id==detail["evidence"][0]["id"])) is not None
  assert session.scalar(select(RelationshipEvidence).where(RelationshipEvidence.relationship_id==links[0]["id"],RelationshipEvidence.evidence_id==detail["evidence"][0]["id"])) is not None

def test_no_match_and_source_failure_are_distinct(tmp_path):
 path=tmp_path/"errors.db"
 with make_client(path): pass
 iid,eid=seed(path,EntityType.ADDRESS,"100 Main St, Fort Worth, TX 76102")
 fake=FakeClient([[],[]]); client=make_client(path); client.app.dependency_overrides[get_geocode_adapter]=lambda:GeocodeAdapter(fake,min_interval=0)
 with client as api: no_match=api.post(f"/investigations/{iid}/transforms/geocode",json={"entity_id":eid})
 assert no_match.status_code==404 and "GEOCODE_NO_MATCH" in no_match.json()["detail"]
 failed=FakeClient([],503); client=make_client(path); client.app.dependency_overrides[get_geocode_adapter]=lambda:GeocodeAdapter(failed,min_interval=0)
 with client as api: unavailable=api.post(f"/investigations/{iid}/transforms/geocode",json={"entity_id":eid})
 assert unavailable.status_code==502 and "GEOCODE_SOURCE_UNAVAILABLE" in unavailable.json()["detail"]
