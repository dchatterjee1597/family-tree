import { newPerson, SCHEMA_VERSION } from './model.mjs';

export function exampleTree() {
  const profiles = [
    ['alex', 'Alex', 'Morgan', 'living', '1995', '', 'This is the starting person in the fictional example tree.'],
    ['jamie', 'Jamie', 'Morgan', 'living', '1998'],
    ['riley', 'Riley', 'Evans', 'living', '1994'],
    ['henry', 'Henry', 'Morgan', 'living', '1967'],
    ['sarah', 'Sarah', 'Reed', 'living', '1969'],
    ['iona', 'Iona', 'Morgan', 'living', '1964'],
    ['owen', 'Owen', 'Clark', 'living', '1963'],
    ['ben', 'Ben', 'Clark', 'living', '1991'],
    ['lucy', 'Lucy', 'Clark', 'living', '1996'],
    ['daniel', 'Daniel', 'Reed', 'living', '1972'],
    ['nina', 'Nina', 'Shah', 'living', '1974'],
    ['maya', 'Maya', 'Reed', 'living', '2000'],
    ['arthur', 'Arthur', 'Morgan', 'deceased', '1938', '2016'],
    ['edith', 'Edith', 'Lawson', 'deceased', '1940', '2021'],
    ['george', 'George', 'Reed', 'deceased', '1942', '2020'],
    ['june', 'June', 'Patel', 'living', '1944'],
    ['peter', 'Peter', 'Morgan', 'deceased', '1941', '2019'],
    ['tom', 'Tom', 'Reed', 'unknown', '1945'],
    ['walter', 'Walter', 'Morgan', 'deceased', '1915', '1988'],
    ['rose', 'Rose', 'Price', 'deceased', '1918', '1996'],
    ['albert', 'Albert', 'Reed', 'deceased', '1916', '1991'],
    ['ida', 'Ida', 'Foster', 'deceased', '1920', '1999'],
  ];
  const groups = [
    [['walter', 'rose'], ['arthur', 'peter']], [['albert', 'ida'], ['george', 'tom']],
    [['arthur', 'edith'], ['iona', 'henry']], [['george', 'june'], ['sarah', 'daniel']],
    [['iona', 'owen'], ['ben', 'lucy']], [['henry', 'sarah'], ['alex', 'jamie']],
    [['daniel', 'nina'], ['maya']], [['alex', 'riley'], []],
  ];
  const demoDetails = {
    alex: { gender: 'male', nicknames: ['Lex'] }, henry: { gender: 'male', nicknames: ['Hank'] },
    sarah: { gender: 'female' }, iona: { gender: 'female' },
    arthur: { gender: 'male', nicknames: ['Art'] }, edith: { gender: 'female' },
  };
  return {
    schemaVersion: SCHEMA_VERSION, homeId: 'alex', siblingLinks: [],
    people: profiles.map(([id, name, surname, status, born, died, notes]) =>
      newPerson({ name, surname, status, born, died, notes, ...demoDetails[id] }, id)),
    families: groups.map(([parents, children], index) => ({ id: 'family-' + index, parents, children })),
  };
}
