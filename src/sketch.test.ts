import {describe,it,expect} from 'vitest';
import {calibrate,tracedRectangle} from './sketch';
describe('calibrated sketch geometry',()=>{
 it('uses the measured segment, not image dimensions, to obtain meter scale',()=>{
  const scale=calibrate({x:100,y:100},{x:500,y:100},8);
  expect(tracedRectangle({x:200,y:200},{x:400,y:550},{x:100,y:100},scale)).toEqual({x:2,y:2,width:4,depth:7});
 });
 it('uses Euclidean reference length and supports reversed rectangle corners',()=>{
  expect(calibrate({x:0,y:0},{x:300,y:400},5)).toBe(.01);
  expect(tracedRectangle({x:500,y:600},{x:100,y:200},{x:100,y:200},.01)).toEqual({x:0,y:0,width:4,depth:4});
 });
 it('rejects missing, degenerate, negative and nonfinite calibration',()=>{
  for(const meters of [0,-3,NaN,Infinity])expect(()=>calibrate({x:0,y:0},{x:100,y:0},meters)).toThrow();
  expect(()=>calibrate({x:0,y:0},{x:2,y:2},4)).toThrow();
  expect(()=>tracedRectangle({x:0,y:0},{x:2,y:2},{x:0,y:0},.01)).toThrow();
 });
 it('preserves out-of-plot coordinates for the geometric validator instead of silently clipping',()=>{
  expect(tracedRectangle({x:0,y:0},{x:400,y:400},{x:100,y:100},.01)).toEqual({x:-1,y:-1,width:4,depth:4});
 });
});
