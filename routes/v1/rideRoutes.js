const express = require('express');
const router = express.Router();
const Joi = require('joi');
const rideController = require('../../controllers/rideController');
const authenticate = require('../../middleware/authMiddleware');
const authorize = require('../../middleware/roleMiddleware');
const validateRequest = require('../../middleware/validationMiddleware');

const cancelRideSchema = Joi.object({
  reason: Joi.string().trim().max(500).optional(),
});
const point = Joi.object({
  address: Joi.string().trim().min(1).max(500).required(),
  coordinates: Joi.array().items(Joi.number()).length(2).required(),
});
const scheduleSchema = Joi.object({
  pickup: point.required(),
  drop: point.required(),
  rideClass: Joi.string().valid('GO', 'PREMIER', 'XL').default('GO'),
  stops: Joi.array().items(point.keys({ sequenceOrder: Joi.number().integer().min(1).optional() })).max(3).default([]),
  slots: Joi.array().items(Joi.object({
    pickupAt: Joi.date().iso().required(),
    returnAt: Joi.date().iso().optional(),
  })).min(1).max(30).required(),
  preferences: Joi.object({
    womenDriver: Joi.boolean().valid(false).optional(),
    extraLuggage: Joi.boolean().valid(false).optional(),
    wheelchairAccess: Joi.boolean().valid(false).optional(),
    driverLanguage: Joi.string().trim().max(40).allow('').optional(),
    note: Joi.string().trim().max(300).allow('').optional(),
    paymentIntent: Joi.string().valid('ON_RIDE', 'ONLINE_AFTER_RIDE').optional(),
  }).optional(),
});

router.use(authenticate);
router.use(authorize('Customer'));

router.get('/my', rideController.getMyRides);
router.get('/active', rideController.getActiveRide);
router.post('/schedule', validateRequest(scheduleSchema), rideController.scheduleRides);
router.post('/:id/sos', rideController.triggerRideSos);
router.get('/:id', rideController.getRideById);
router.patch('/:id/cancel', validateRequest(cancelRideSchema), rideController.cancelRide);

module.exports = router;
