import { parseMapPoint } from "../../utils/mapPoint";

test.each(["23.79747, 90.42404", "  ২৩.৭৯৭৪৭,৯০.৪২৪০৪  "])("accepts an exact workplace pin %s", text => {
  expect(parseMapPoint(text)).toEqual({ latitude: 23.79747, longitude: 90.42404 });
});

test.each(["90.42404,23.79747", "23.7,", "0,181", "23,90,77", "-91,0"])("rejects invalid numeric pair %s", text => {
  expect(parseMapPoint(text)).toBeNull();
});

test("leaves written addresses available to place search", () => {
  expect(parseMapPoint("Unit 14, Demo Centre, Dhaka, Bangladesh")).toBeUndefined();
});
